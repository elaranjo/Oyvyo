/* Production chat/native tab creation and actual registered target lifecycle.
 * Planner, assessor and consent are fixtures; both tabs use production services. No installed-release
 * attestation, rendered panel, real model quality or installed release claim. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, WebContentsView, clipboard, dialog, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-tab-creation-chat-')); app.setPath('userData', temp);
const { pageToolsDispatcher } = require('../../dist/tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime, createTab, switchToTab, closeTab, activateTabForTask, createTabForTask, closeTabAndWait, getActiveTabIdForWindow, getTabDomainWindowId , resetBrowserTabsForTests} = require('../../dist/main/tabs');
const { windowContextRegistry } = require('../../dist/profiles/window_context_registry');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { BrowserManager } = require('../../dist/core/browser_manager');
const { VisualPerceptionLayer } = require('../../dist/ai/visual_perception');
const { PageUnderstandingService } = require('../../dist/ai/page_understanding_service');
const { handleChatInput, registerChatRuntime } = require('../../dist/main/chat');
const { sharedPermissionManager } = require('../../dist/agents/agent_permissions');
const { settingsCache } = require('../../dist/main/settings');
const { abortCurrentChat } = require('../../dist/main/chat');
const { AgentPrivateInputs } = require('../../dist/security/agent_private_input');
const { TASK_OBSERVATION } = require('../../dist/core/browser_task_runtime');
const { createHash } = require('node:crypto');
let admittedReceipt, uncertainAttribution = false, currentTargetId, currentVariant, secretSeed = '';
const nativeReceipts = [], scopeReceipts = [];
let maxPromptBytes = 0, externalEffectAssessments = 0, destinationRequests = 0, preparedBeforeNavigation = 0;
let manager, activeExtensions, commandQueue = [], nextOccurrenceMode = false, goalChecks = 0;
let owner, view, client, server, command, taskCounter = 0, modelCalls = 0, zoomWrites = 0, findRequests = 0;
let clipboardWrites = 0, fileExports = 0, dialogs = 0;
const originalClipboardWrite = clipboard.writeText, originalSaveDialog = dialog.showSaveDialog;
const failFixture = error => { const detail = String(error?.stack ?? error); console.error('Controlled activation fixture fatal:', secretSeed ? detail.split(secretSeed).join('[redacted]') : detail); app.exit(1); };
process.on('uncaughtException', failFixture); process.on('unhandledRejection', failFixture);
(async () => {
  try {
    await app.whenReady();
    server = http.createServer((request, response) => {
      if (request.url !== '/api/chat') {
        if (request.url !== '/') {
          destinationRequests++; assert.ok(currentTargetId); const target = getBrowserTabs().get(currentTargetId);
          const probe = new AgentPrivateInputs({ profileId: target.profileId, tabId: target.id, url: target.view.webContents.getURL() }); probe.watchDestruction(target.view.webContents, () => {});
          assert.ok(!probe.sanitizeText(secretSeed).includes(secretSeed)); probe.clear();
        }
        response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(`<title>${request.url === '/' ? 'Native fixture' : 'Other controlled target'}</title><p>Public receipt</p><p>Public receipt</p><p>${request.url === "/" ? "" : secretSeed}</p>`); return; }
      let body = ''; request.on('data', chunk => { body += chunk; }); request.on('end', () => {
        try {
          const input = JSON.parse(body), prompt = input.messages.at(-1).content;
          assert.ok(!prompt.includes(secretSeed));
          if (!prompt.includes('Verify the consequence of one browser action') && manager?.getCurrentTabId() === tabId) assert.ok(!prompt.includes('Other controlled target'));
          response.setHeader('content-type', 'application/json');
          if (prompt.includes('Verify the consequence of one browser action')) {
            assert.ok(uncertainAttribution); assert.ok(prompt.includes('HOST NATIVE READBACK (reference native_after'));
            externalEffectAssessments++;
            response.end(JSON.stringify({ message: { content: JSON.stringify({ effect: 'uncertain', impact: 'nonblocking', evidence: ['before_page', 'after_page', 'native_after'],
              uncertainty: 'Fixture external evaluator preserves uncertain attribution while current closure remains observable.' }) }, done: true })); return;
          }
          assert.ok(prompt.includes('HOST NATIVE TOOL CAPABILITIES'));
          maxPromptBytes = Math.max(maxPromptBytes, Buffer.byteLength(prompt)); assert.ok(Buffer.byteLength(prompt) <= 7000); modelCalls++;
          response.end(JSON.stringify({ message: { content: JSON.stringify({ action_type: 'native_tool', target_id: null, x: null, y: null,
            value: JSON.stringify(commandQueue.shift() ?? command), thought: 'Requested native service state becomes observable', effect_dependency: 'independent' }) }, done: true }));
        } catch { response.statusCode = 500; response.end(JSON.stringify({ error: 'unsupported_controlled_fixture_request' })); }
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${server.address().port}`, profile = { id: 'execution-profile', partition: 'persist:profile-execution-profile', status: 'active' };
    if(process.env.OYVYO_AUTO_CAPTURE_FIXTURE==='1')fs.mkdirSync(path.join(temp,'profiles',profile.id),{recursive:true,mode:0o700});
    const tabId = 'execution-tab'; let windowId;
    owner = new BrowserWindow({ show: false, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    windowId = `window-${owner.id}`;
    windowContextRegistry.bindWindow(owner, profile); assert.ok(windowContextRegistry.activateWindow(owner, profile));
    registerTabsRuntime({ getMainWindow: () => owner, getWindowById: id => id === windowId ? owner : null, isBusy: () => Boolean(activeExtensions?.isBusy), getBrowserSession: partition => session.fromPartition(partition) });
    assert.equal(getTabDomainWindowId(), windowId);
    assert.equal(createTab(endpoint, profile, { id: tabId, targetWindowId: windowId, activation: 'foreground' }), tabId);
    view = getBrowserTabs().get(tabId).view;
    if (view.webContents.isLoading()) await new Promise(resolve => view.webContents.once('did-stop-loading', resolve));
    const actualZoom = view.webContents.setZoomFactor.bind(view.webContents), actualFind = view.webContents.findInPage.bind(view.webContents);
    view.webContents.setZoomFactor = factor => { zoomWrites++; return actualZoom(factor); };
    view.webContents.findInPage = (text, options) => { findRequests++; return actualFind(text, options); };
    clipboard.writeText = () => { clipboardWrites++; throw new Error('Clipboard is outside this smoke scope'); };
    dialog.showSaveDialog = () => { dialogs++; throw new Error('Save dialog is outside this smoke scope'); };
    view.webContents.savePage = () => { fileExports++; throw new Error('Export is outside this smoke scope'); };
    view.webContents.printToPDF = () => { fileExports++; throw new Error('PDF is outside this smoke scope'); };
    client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: temp } });
    assert.equal((await client.start()).state, 'ready');
    const beginNative = client.beginNativeToolAction.bind(client);
    client.beginNativeToolAction = async (...args) => { const receipt = await beginNative(...args); admittedReceipt = structuredClone(receipt); nativeReceipts.push(structuredClone(receipt)); return receipt; };
    const nextAction = client.nextTaskAction.bind(client);
    client.nextTaskAction = async (...args) => { try { return await nextAction(...args); } catch (error) { console.error('Controlled fixture planning rejection:', error.message); throw error; } };
    manager = new BrowserManager();
    manager.setActiveTabProvider(id => { const tab = getBrowserTabs().get(id ?? getActiveTabIdForWindow(windowId)); return tab ? { tabId: tab.id, webContents: tab.view.webContents } : undefined; });
    await manager.attachToTab(tabId);
    const attach = manager.attachToTab.bind(manager);
    manager.attachToTab = async (...args) => {
      if (args[0] === currentTargetId && currentVariant === 'cdp-unavailable') { await manager.disconnect(); return undefined; }
      const result = await attach(...args);
      if (args[0] === currentTargetId && currentVariant === 'cancel-after-transfer') abortCurrentChat(windowId);
      return result;
    };
    const transition = client.transitionTaskTab.bind(client);
    client.transitionTaskTab = async (...args) => { const receipt = await transition(...args); scopeReceipts.push(structuredClone(receipt)); return receipt; };
    const executeNative = pageToolsDispatcher.executeTaskTool.bind(pageToolsDispatcher);
    pageToolsDispatcher.executeTaskTool = async request => {
      const prepare = request.prepareCreatedTab;
      const result = await executeNative({ ...request, ...(prepare ? { prepareCreatedTab: async id => {
        currentTargetId = id;
        const target = getBrowserTabs().get(id); assert.ok(target); assert.ok(['', 'about:blank'].includes(target.view.webContents.getURL()));
        if (currentVariant === 'preparation-failed') throw new Error('Controlled redaction preparation failure');
        await prepare(id); preparedBeforeNavigation++;
        if (currentVariant === 'destination-changed') await target.view.webContents.loadURL('about:blank#foreign');
        if (currentVariant === 'destination-replaced') {
          const originalContents = target.view.webContents;
          await new Promise(resolve => { originalContents.once('destroyed', () => queueMicrotask(resolve)); originalContents.close({ waitForBeforeUnload: false }); });
          assert.equal(getBrowserTabs().has(id), false);
          assert.equal(createTab('about:blank', profile, { id, openerTabId: tabId, targetWindowId: windowId, activation: 'background' }), id);
        }
        if (currentVariant === 'cancel-before-navigation') abortCurrentChat(windowId);
      } } : {}) });
      if (currentVariant === 'post-activation-navigation' && result.tool === 'tab_create' && result.executionStatus === 'dispatched') await getBrowserTabs().get(currentTargetId).view.webContents.loadURL(endpoint + '/current-destination');
      return result;
    };
    const perception = new VisualPerceptionLayer(manager), pageUnderstanding = new PageUnderstandingService(manager);
    const diagnostics = [], outgoing = [], evaluations = [];
    const send = owner.webContents.send.bind(owner.webContents);
    owner.webContents.send = (channel, payload) => { outgoing.push({ channel, payload: structuredClone(payload) }); send(channel, payload); };
    let pins = 0, unpins = 0, genericExecutions = 0, manualBlocks = 0;
    const reasoning = { pinActiveTask: () => { pins++; }, unpinActiveTask: () => { unpins++; }, ensureReady: async () => true,
      setChatOpen: () => {}, listModels: async () => [], generate: async () => ({ response: '' }),
      chat: async ({ messages }) => {
        assert.equal(pageToolsDispatcher.isAgentControlActive(), true);
        assert.equal(manager.getCurrentTabId(), currentTargetId);
        assert.ok(!JSON.stringify(messages).includes(secretSeed));
        const currentContents = getBrowserTabs().get(currentTargetId).view.webContents;
        const before = currentContents.getZoomFactor();
        assert.equal((await pageToolsDispatcher.executeCommand('set-zoom', currentContents, { zoomLevel: 2 })).status, 'error');
        assert.equal(currentContents.getZoomFactor(), before); manualBlocks++;
        const prompt = messages[0].content;
        assert.ok(prompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)'));
        const state = JSON.parse(prompt.match(/HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Native delivery|HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Cite only/).slice(1).find(Boolean));
        const completion = prompt.includes('TASK COMPLETION ASSESSMENT');
        evaluations.push({ completion, state, pageQuoteRequired: false });
        const pending = completion && nextOccurrenceMode && state.tab_count > 1;
        return { response: JSON.stringify(completion ? {answer:(!pending)?{schema_version:1,text:('The current controlled native readback satisfies the requested browser service state.')}:null, next_requirement: pending ? { kind: 'action', missing_delivery: 'Original source tab is still open', next_step: 'Close the original source tab using current native inventory' } : null, status: pending ? 'pending' : 'complete', completed: !pending, quote: null, confidence: 0.99,
          evidence: ['page_after', 'native_after'], explanation: 'The current controlled native readback satisfies the requested browser service state.' }
          : { effect: uncertainAttribution ? 'uncertain' : 'confirmed', impact: 'nonblocking', evidence: ['before_page', 'after_page', 'native_after'], uncertainty: uncertainAttribution ? 'Current activation is observable, but this fixture leaves its causal attribution uncertain.' : null }) };
      } };
    const extensions = { isBusy: false, embeddedModels: reasoning, browserManager: manager, pageUnderstanding,
      actionAgent: { visualPerception: perception, execute: async () => { genericExecutions++; throw new Error('Native command reached generic executor'); },
        scheduleCursorDismissal: async () => {} } };
    activeExtensions = extensions;
    assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
    settingsCache.provider = 'ollama'; settingsCache.ollamaUrl = endpoint; settingsCache.models.controller = 'native-chat-fixture'; settingsCache.models.action = 'native-chat-fixture';
    registerChatRuntime({ operationalCheckpointsEnabled:process.env.OYVYO_AUTO_CAPTURE_FIXTURE==='1', getExtensions: () => extensions, getSidecar: () => client, appendSessionLog: item => diagnostics.push(item) });
    let approved = true, approvalRequests = 0, manualCloseBlocks = 0;
    sharedPermissionManager.setRequestHandler(request => {
      approvalRequests++;
      assert.equal(request.command.type, 'nativeTool'); assert.equal(request.risk, 'mutating');
      assert.ok(['tab_create', 'tab_close'].includes(request.command.data.tool));
      if (request.command.data.tool === 'tab_create') assert.equal(request.destinationOrigin, endpoint);
      assert.equal(closeTab(tabId), false); manualCloseBlocks++;
      assert.equal(closeTab(tabId, { taskPermit: {}, includePinned: true, confirmSensitive: true }), false); manualCloseBlocks++;
      sharedPermissionManager.resolve(request.id, approved);
    });
    const results = [];
    for (const variant of ['approved', 'declined', 'preparation-failed', 'cancel-before-navigation', 'destination-changed', 'destination-replaced', 'post-activation-navigation', 'cdp-unavailable', 'cancel-after-transfer', 'close-origin']) {
      currentVariant = variant; currentTargetId = undefined; approved = variant !== 'declined'; uncertainAttribution = false;
      nextOccurrenceMode = variant === 'close-origin'; goalChecks = 0;
      secretSeed = `CONTROLLED_CREATION_SECRET_${variant}_9281`;
      const donor = new AgentPrivateInputs({ profileId: profile.id, tabId, url: endpoint }); donor.bindTask('donor'); donor.watchDestruction(view.webContents, () => {});
      const privateRef = donor.prepare(`senha="${secretSeed}"`).instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)[0];
      donor.resolveCommand({ actionId: 'donor', actionType: 'type', targetId: 1, value: privateRef }, { type: 'replaceText', data: { id: 1, text: privateRef } },
        { profileId: profile.id, tabId, taskId: 'donor', url: endpoint, fieldOrigin: endpoint, destinationOrigin: endpoint, approved: true }); donor.clear();
      command = { tool: 'tab_create', url: endpoint + '/other' }; commandQueue = [command];
      if (nextOccurrenceMode) commandQueue.push({ tool: 'tab_close', tab_id: tabId });
      const beforeCalls = modelCalls, beforeEval = evaluations.length, beforeDiagnostics = diagnostics.length, beforeReceipts = nativeReceipts.length, beforeScopes = scopeReceipts.length;
      const beforeRequests = destinationRequests, beforePrepared = preparedBeforeNavigation, beforeIds = [...getBrowserTabs().keys()];
      const expectedSuccess = ['approved', 'post-activation-navigation', 'close-origin'].includes(variant);
      const expectedTransferred = ['approved', 'post-activation-navigation', 'cdp-unavailable', 'cancel-after-transfer', 'close-origin'].includes(variant);
      const result = await handleChatInput(`Abra ${endpoint}/other em uma nova aba${nextOccurrenceMode ? ' e feche a aba anterior' : ''}`, tabId);
      const targetId = currentTargetId, target = targetId && getBrowserTabs().get(targetId), targetContents = target?.view.webContents;
      assert.equal(result.success, expectedSuccess, JSON.stringify(target?.messages.at(-1) ?? getBrowserTabs().get(tabId)?.messages.at(-1)));
      assert.equal(modelCalls - beforeCalls, nextOccurrenceMode ? 2 : 1);
      assert.equal(extensions.isBusy, false); assert.equal(pageToolsDispatcher.isAgentControlActive(), false); assert.equal(manager.getCurrentTabId(), undefined);
      const receipts = nativeReceipts.slice(beforeReceipts), scopes = scopeReceipts.slice(beforeScopes), events = diagnostics.slice(beforeDiagnostics);
      assert.equal(scopes.length, expectedTransferred ? 1 : 0);
      assert.equal(receipts.length, variant === 'declined' ? 0 : nextOccurrenceMode ? 2 : 1);
      if (variant === 'declined') { assert.equal(targetId, undefined); assert.deepEqual([...getBrowserTabs().keys()], beforeIds); }
      else { assert.ok(targetId && !beforeIds.includes(targetId)); assert.equal(targetContents.isDestroyed(), false); }
      if (!expectedTransferred) {
        assert.equal(getActiveTabIdForWindow(windowId), tabId); assert.equal(evaluations.length - beforeEval, 0);
        assert.equal(destinationRequests, beforeRequests);
        if (targetContents) assert.ok(['', 'about:blank', 'about:blank#foreign'].includes(targetContents.getURL()));
      } else {
        assert.equal(getActiveTabIdForWindow(windowId), targetId);
        assert.equal(scopes[0].before.tab_id, tabId); assert.equal(scopes[0].tab_id, targetId); assert.equal(receipts[0].scope.task_id, scopes[0].before.task_id);
        assert.equal(target.messages.at(-1).success, expectedSuccess);
        const nextInputs = new AgentPrivateInputs({ profileId: profile.id, tabId: targetId, url: targetContents.getURL() }); nextInputs.watchDestruction(targetContents, () => {});
        assert.ok(!nextInputs.sanitizeText(secretSeed).includes(secretSeed)); nextInputs.clear();
        assert.ok(outgoing.some(event => event.channel === 'tab-messages-updated' && event.payload.tabId === targetId));
        if (expectedSuccess) {
          assert.equal(evaluations.length - beforeEval, nextOccurrenceMode ? 4 : 2);
          assert.equal(evaluations[beforeEval].state.kind, 'tab_creation'); assert.equal(evaluations[beforeEval].state.created_tab_id, targetId);
          assert.equal(evaluations[beforeEval].state.previous_tab_count, beforeIds.length);
          assert.ok(events.some(item => item.event === 'rust-tab-scope-transferred' && item.tabId === targetId));
          if (nextOccurrenceMode) { assert.equal(receipts[1].scope.tab_id, targetId); assert.equal(getBrowserTabs().has(tabId), false); }
        } else if (variant === 'cdp-unavailable') assert.ok(events.some(item => item.event === 'rust-action-outcome-uncertain'));
      }
      if (variant !== 'declined') {
        switchToTab(tabId);
        const ids = [...getBrowserTabs().keys()];
        const replay = await createTabForTask(receipts[0].scope, endpoint + '/other', receipts[0], () => true, () => { throw new Error('Replay must never prepare'); });
        assert.equal(replay.status, 'denied'); assert.deepEqual([...getBrowserTabs().keys()], ids);
      }
      results.push({ variant, completed: expectedSuccess, actualNewTabCreated: Boolean(targetId), sameTaskTransferred: scopes.length === 1,
        nativeActions: receipts.length, independentAssessments: evaluations.length - beforeEval, busyReleased: true,
        destinationRequests: destinationRequests - beforeRequests, preparedBeforeNavigation: preparedBeforeNavigation - beforePrepared, physicalReplayDenied: variant !== 'declined' });
      if (variant !== 'close-origin') { switchToTab(tabId); if (targetId) await closeTabAndWait(targetId, { includePinned: true, forceClose: true, applyLastTabPolicy: false }); }
    }
    assert.equal(genericExecutions, 0); assert.equal(pins, unpins); assert.equal(clipboardWrites, 0); assert.equal(fileExports, 0); assert.equal(dialogs, 0);
    if(process.env.OYVYO_AUTO_CAPTURE_FIXTURE==='1')assert.ok(diagnostics.some(item=>item.event==='agent-operational-checkpoint-committed'));
    const report = { passed: true, automaticOperationalCapture:process.env.OYVYO_AUTO_CAPTURE_FIXTURE==='1', productionChatRuntime: true, actualSharedCreationNavigationAndActivation: true, actualDestinationIsolatedCdp: true, actualRustScopeAuthority: true,
      fixturePlanner: true, fixtureAssessor: true, fixtureConsent: true, inheritedPrivateSurfaceSeededHostOnly: true, targetDomSecretEchoRedacted: true,
      sourceAndTargetTabsCreatedByProductionService: true, renderedUiVerified: false, realModelQualityAttested: false, selfClosePending: true,
      platform: process.platform, arch: process.arch, results, approvalRequests, manualCloseBlocks, modelCalls, preparedBeforeNavigation, destinationRequests,
      maxPromptBytes, genericExecutions, clipboardWrites, fileExports, dialogs };
    if (process.env.OYVYO_TAB_CREATION_CHAT_REPORT) fs.writeFileSync(process.env.OYVYO_TAB_CREATION_CHAT_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (error) { console.error('Native tab creation chat smoke failed:', error); process.exitCode = 1; }
  finally {
    sharedPermissionManager.cancelAll(); sharedPermissionManager.setRequestHandler(() => {});
    if (manager) await manager.disconnect(); if (client) await client.stop(1500);
    clipboard.writeText = originalClipboardWrite; dialog.showSaveDialog = originalSaveDialog; pageToolsDispatcher.setAgentStatus(false, 'USER');
    registerChatRuntime({ getExtensions: () => null, appendSessionLog: () => {} });
    for (const tab of getBrowserTabs().values()) if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close({ waitForBeforeUnload: false });
    resetBrowserTabsForTests(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (owner && !owner.isDestroyed()) owner.destroy(); if (server) await new Promise(resolve => server.close(resolve));
    fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})().catch(error => { console.error('Native tab creation chat smoke failed:', error); app.exit(1); });
