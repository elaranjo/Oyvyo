/* Production chat one-action native self-close and actual registered source/survivor lifecycle.
 * Planner, assessor, consent and pinned flag are fixtures; both tabs use production services. No installed-release
 * attestation, rendered panel, real model quality or installed release claim. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, WebContentsView, clipboard, dialog, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-tab-self-close-chat-')); app.setPath('userData', temp);
const { pageToolsDispatcher } = require('../../dist/tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime, createTab, switchToTab, closeTab, activateTabForTask, selfCloseTabForTask, closeTabAndWait, getActiveTabIdForWindow, getTabDomainWindowId } = require('../../dist/main/tabs');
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
let maxPromptBytes = 0, externalEffectAssessments = 0, variantApprovals = 0, staleDestinationInjected = false;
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
      if (request.url !== '/api/chat') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(`<title>${request.url === '/' ? 'Native fixture' : 'Other controlled target'}</title><p>Public receipt</p><p>Public receipt</p><p>${request.url === "/" ? "" : secretSeed}</p>`); return; }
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
          assert.ok(prompt.includes('resource_id=tabs supports native_state/tab_absent'));
          const action = { action_type: 'native_tool', target_id: null, x: null, y: null, value: JSON.stringify(commandQueue.shift() ?? command), thought: 'The source tab becomes absent', effect_dependency: 'independent' };
          const expectation = { schema_version: 1, subject: { kind: 'native_resource', resource_id: 'tabs' }, predicate: { kind: 'native_state', state: { kind: 'tab_absent', tab_id: command.tab_id } } };
          response.end(JSON.stringify({ message: { content: JSON.stringify({ action, expectation }) }, done: true }));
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
    registerTabsRuntime({ getMainWindow: () => owner, getWindowById: id => id === windowId ? owner : null, isBusy: () => Boolean(activeExtensions?.isBusy), getBrowserManager: () => manager, getBrowserSession: partition => session.fromPartition(partition) });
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
    assert.ok(client.status.capabilities.includes('agent.typed-effect-expectation.v1'));
    const baselines = [], protectedSnapshots = [], observeTask = client.observeTask.bind(client);
    client.observeTask = async (...args) => { const value = args[1]?.content?.native_tabs_baseline; if (args[1]?.protectedData) protectedSnapshots.push({ hasBaseline: Boolean(value), leaked: JSON.stringify(args[1]).includes(secretSeed) }); if (value) baselines.push(structuredClone(value)); return observeTask(...args); };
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
    let syntheticMetadataTimeout = false;
    client.transitionTaskTab = async (...args) => { if (currentVariant === 'metadata-retry' && !syntheticMetadataTimeout) { syntheticMetadataTimeout = true; throw new Error('Sidecar request timed out: agent_transition_tab'); } const receipt = await transition(...args); scopeReceipts.push(structuredClone(receipt)); return receipt; };
    const executeNative = pageToolsDispatcher.executeTaskTool.bind(pageToolsDispatcher);
    pageToolsDispatcher.executeTaskTool = async request => {
      if (currentVariant === 'destination-navigation' && !staleDestinationInjected) { staleDestinationInjected = true; await getBrowserTabs().get(currentTargetId).view.webContents.loadURL(endpoint + '/changed'); }
      const commit = request.commitSelfCloseHandover;
      return executeNative({ ...request, ...(commit ? { commitSelfCloseHandover: async packet => {
        assert.equal(packet.state.kind, 'tab_close_handover'); assert.equal(packet.state.closing_tab_id, tabId); assert.equal(packet.state.active_tab_id, currentTargetId);
        const handover = await commit(packet);
        assert.equal(getBrowserTabs().get(tabId).view.webContents.isDestroyed(), false);
        assert.equal(manager.getCurrentTabId(), currentTargetId);
        if (currentVariant === 'cancel-before-close') abortCurrentChat(windowId);
        if (currentVariant === 'guidance-before-close') assert.equal((await handleChatInput('Inspecione antes de fechar: CONTROLLED_GUIDANCE_KEEP_ORIGIN', currentTargetId)).queued, true);
        return handover;
      } } : {}) });
    };
    const perception = new VisualPerceptionLayer(manager), pageUnderstanding = new PageUnderstandingService(manager);
    const diagnostics = [], outgoing = [], evaluations = [];
    const send = owner.webContents.send.bind(owner.webContents);
    owner.webContents.send = (channel, payload) => { outgoing.push({ channel, payload: structuredClone(payload) }); send(channel, payload); };
    let pins = 0, unpins = 0, genericExecutions = 0, manualBlocks = 0;
    const reasoning = { pinActiveTask: () => { pins++; }, unpinActiveTask: () => { unpins++; }, ensureReady: async () => true,
      setChatOpen: () => {}, listModels: async () => [], generate: async () => ({ response: '' }),
      chat: async ({ messages }) => {
        const assessmentPrompt = messages.map(message => String(message.content)).join('\n');
        if (assessmentPrompt.includes('TASK COMPLETION ASSESSMENT') && !assessmentPrompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)')) return { response: JSON.stringify({ answer: null, status: 'pending', completed: false, quote: null, confidence: 1, evidence: ['page_after'], explanation: 'Controlled operation is pending.', next_requirement: { kind: 'action', missing_delivery: 'Close the source tab', next_step: 'Use the authorized native tool and verify its readback' } }) };
        assert.equal(pageToolsDispatcher.isAgentControlActive(), true);
        assert.equal(manager.getCurrentTabId(), currentTargetId);
        assert.ok(!JSON.stringify(messages).includes(secretSeed));
        const currentContents = getBrowserTabs().get(currentTargetId).view.webContents;
        const before = currentContents.getZoomFactor();
        assert.equal((await pageToolsDispatcher.executeCommand('set-zoom', currentContents, { zoomLevel: 2 })).status, 'error');
        assert.equal(currentContents.getZoomFactor(), before); manualBlocks++;
        const prompt = messages[0].content;
        if (prompt.startsWith("Classify whether the user's latest message")) return { response: JSON.stringify({ objective_changed: false, objective: null, confidence: 1 }) };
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
      approvalRequests++; variantApprovals++;
      assert.equal(request.command.type, 'nativeTool'); assert.equal(request.risk, 'mutating');
      assert.equal(request.command.data.tool, 'tab_close'); assert.equal(request.command.data.tab_id, tabId);
      assert.equal(request.target.tagName, 'tab');
      assert.ok(request.target.text.includes(getBrowserTabs().get(tabId).title.trim()));
      assert.ok(request.target.text.includes(getBrowserTabs().get(currentTargetId).title.trim()));
      assert.equal(closeTab(request.command.data.tab_id), false); manualCloseBlocks++;
      assert.equal(closeTab(request.command.data.tab_id, { taskPermit: {}, includePinned: true, confirmSensitive: true }), false); manualCloseBlocks++;
      sharedPermissionManager.resolve(request.id, approved && !(['destination-navigation', 'guidance-before-close'].includes(currentVariant) && variantApprovals > 1));
    });
    const results = [];
    for (const variant of ['approved', 'declined', 'cdp-unavailable', 'cancel-after-transfer', 'cancel-before-close']) {
      currentVariant = variant; variantApprovals = 0; staleDestinationInjected = false; approved = variant !== 'declined'; uncertainAttribution = false; nextOccurrenceMode = false;
      const probeScope = { task_id: 'read-only-probe', profile_id: profile.id, tab_id: tabId, window_id: windowId, objective_revision: 1, generation: 1, observation_fingerprint: 'a'.repeat(64) };
      assert.ok(!pageToolsDispatcher.prepareTaskToolContext(probeScope, true, true, true).scopedTabs.includes(tabId), 'No eligible survivor in the last-tab case');
      const targetId = createTab(endpoint + '/other', profile, { targetWindowId: windowId, activation: 'background' });
      currentTargetId = targetId; assert.ok(targetId);
      const target = getBrowserTabs().get(targetId), targetContents = target.view.webContents;
      if (targetContents.isLoading()) await new Promise(resolve => targetContents.once('did-stop-loading', resolve));
      secretSeed = `CONTROLLED_SELF_CLOSE_SECRET_${variant}_9281`;
      const donor = new AgentPrivateInputs({ profileId: profile.id, tabId, url: endpoint }); donor.bindTask('donor'); donor.watchDestruction(view.webContents, () => {});
      const privateRef = donor.prepare(`senha="${secretSeed}"`).instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)[0];
      donor.resolveCommand({ actionId: 'donor', actionType: 'type', targetId: 1, value: privateRef }, { type: 'replaceText', data: { id: 1, text: privateRef } },
        { profileId: profile.id, tabId, taskId: 'donor', url: endpoint, fieldOrigin: endpoint, destinationOrigin: endpoint, approved: true }); donor.clear();
      await targetContents.loadURL(endpoint + '/other');
      getBrowserTabs().get(tabId).isPinned = true;
      assert.ok(!pageToolsDispatcher.prepareTaskToolContext(probeScope, true, true, true).scopedTabs.includes(tabId));
      getBrowserTabs().get(tabId).isPinned = false;
      if (variant === 'pinned') target.isPinned = true;
      target.messages.push({ id: 'prior-history-' + variant, role: 'assistant', text: 'Preserved destination conversation' });
      command = { tool: 'tab_close', tab_id: tabId }; commandQueue = [command];
      const originalSource = view.webContents;
      const beforeCalls = modelCalls, beforeEval = evaluations.length, beforeDiagnostics = diagnostics.length, beforeReceipts = nativeReceipts.length, beforeScopes = scopeReceipts.length, beforeBaseline = baselines.length, beforeProtected = protectedSnapshots.length;
      const expectedSuccess = ['approved', 'pinned', 'metadata-retry'].includes(variant);
      const result = await handleChatInput('Feche esta aba e continue a tarefa na aba sobrevivente desta janela', tabId);
      const outcomeMessage = getBrowserTabs().get(tabId)?.messages.at(-1) ?? target.messages.at(-1);
      assert.equal(JSON.parse(outcomeMessage.thinking).success, expectedSuccess, JSON.stringify(outcomeMessage));
      if (outcomeMessage.success !== undefined) assert.equal(outcomeMessage.success, expectedSuccess);
      assert.ok(baselines.slice(beforeBaseline).some(item => item.active_tab_id === tabId && item.tab_ids.includes(tabId) && item.tab_ids.includes(targetId))); assert.ok(protectedSnapshots.slice(beforeProtected).some(item => item.hasBaseline)); assert.ok(protectedSnapshots.every(item => !item.leaked));
      if (!['destination-navigation', 'guidance-before-close'].includes(variant)) assert.equal(result.success, expectedSuccess);
      if (['destination-navigation', 'guidance-before-close'].includes(variant)) assert.ok(modelCalls > beforeCalls); else assert.equal(modelCalls - beforeCalls, 1); assert.equal(extensions.isBusy, false); assert.equal(pageToolsDispatcher.isAgentControlActive(), false); assert.equal(manager.getCurrentTabId(), undefined);
      assert.equal(getActiveTabIdForWindow(windowId), ['declined', 'destination-navigation'].includes(variant) ? tabId : targetId); assert.equal(targetContents.isDestroyed(), false);
      const receipts = nativeReceipts.slice(beforeReceipts), scopes = scopeReceipts.slice(beforeScopes), events = diagnostics.slice(beforeDiagnostics);
      if (['declined', 'destination-navigation'].includes(variant)) { assert.equal(receipts.length, 0); assert.equal(scopes.length, 0); assert.equal(evaluations.length - beforeEval, 0); assert.equal(target.messages.length, 1); }
      else {
        assert.equal(scopes.length, 1); assert.equal(scopes[0].before.tab_id, tabId); assert.equal(scopes[0].tab_id, targetId);
        assert.equal(receipts.length, 1); assert.equal(receipts[0].scope.task_id, scopes[0].before.task_id);
        assert.ok(target.messages.some(message => message.id === 'prior-history-' + variant));
        const taskMessage = target.messages.findLast(message => message.role === 'assistant' && message.id !== 'prior-history-' + variant);
        assert.ok(taskMessage); assert.equal(JSON.parse(taskMessage.thinking).success, expectedSuccess);
        const nextInputs = new AgentPrivateInputs({ profileId: profile.id, tabId: targetId, url: targetContents.getURL() }); nextInputs.watchDestruction(targetContents, () => {});
        assert.ok(!nextInputs.sanitizeText(secretSeed).includes(secretSeed)); nextInputs.clear();
        assert.ok(outgoing.some(event => event.channel === 'tab-messages-updated' && event.payload.tabId === targetId));
        if (expectedSuccess) {
          assert.equal(originalSource.isDestroyed(), true); assert.equal(getBrowserTabs().has(tabId), false); assert.equal(evaluations.length - beforeEval, 2);
          assert.equal(evaluations.at(-1).state.kind, 'tab_self_close'); assert.equal(evaluations.at(-1).state.closing_tab_present, false);
          assert.equal(evaluations.at(-1).state.active_tab_id, targetId); assert.ok(events.some(item => item.event === 'rust-tab-scope-transferred' && item.reason === 'authorized_self_close_before_destruction'));
        } else { assert.equal(originalSource.isDestroyed(), false); assert.equal(getBrowserTabs().has(tabId), true); if (variant === 'guidance-before-close') assert.ok(events.some(item => item.event === 'self-close-guidance-reconciled')); else assert.equal(evaluations.length - beforeEval, 0); }
        if (!expectedSuccess) switchToTab(tabId);
        const inventoryBeforeReplay = [...getBrowserTabs().keys()];
        const replay = await selfCloseTabForTask(receipts[0].scope, targetId, receipts[0], () => true, () => { throw new Error('Replay must not prepare'); }, () => { throw new Error('Replay must not commit'); });
        assert.equal(replay, 'denied'); assert.deepEqual([...getBrowserTabs().keys()], inventoryBeforeReplay);
      }
      results.push({ variant, completed: expectedSuccess, originalSourceDestroyed: originalSource.isDestroyed(), sameTaskTransferred: scopes.length === 1,
        nativeActions: receipts.length, planningCalls: modelCalls - beforeCalls, suspendedRequestAccepted: result.success && !outcomeMessage.success, independentAssessments: evaluations.length - beforeEval, busyReleased: true, destinationConversationPreserved: true });
      if (!getBrowserTabs().has(tabId)) {
        assert.equal(createTab(endpoint, profile, { id: tabId, targetWindowId: windowId, activation: 'foreground' }), tabId);
        view = getBrowserTabs().get(tabId).view;
        if (view.webContents.isLoading()) await new Promise(resolve => view.webContents.once('did-stop-loading', resolve));
      }
      switchToTab(tabId); await closeTabAndWait(targetId, { includePinned: true, forceClose: true, applyLastTabPolicy: false });
    }
    assert.equal(genericExecutions, 0); assert.equal(pins, unpins); assert.equal(clipboardWrites, 0); assert.equal(fileExports, 0); assert.equal(dialogs, 0);
    if(process.env.OYVYO_AUTO_CAPTURE_FIXTURE==='1')assert.ok(diagnostics.some(item=>item.event==='agent-operational-checkpoint-committed'));
    const report = { passed: true, automaticOperationalCapture:process.env.OYVYO_AUTO_CAPTURE_FIXTURE==='1', productionChatRuntime: true, actualSharedSelfCloseAndActivationServices: true, actualDestinationIsolatedCdp: true, actualRustScopeAuthority: true, typedFixtureGate: true, protectedSnapshotCount: protectedSnapshots.length,
      fixturePlanner: true, fixtureAssessor: true, fixtureConsent: true, inheritedPrivateSurfaceSeededHostOnly: true, targetDomSecretEchoRedacted: true,
      sourceAndTargetTabsCreatedByProductionService: true, metadataRetryTested: false, pinnedFlagIsFixture: true,
      renderedUiVerified: false, realModelQualityAttested: false, lastTabPolicyPending: true, lastTabDiscoveryWithheldWithoutSurvivor: true, pinnedSourceDiscoveryWithheld: true, beforeUnloadOsChoicePending: true, platform: process.platform, arch: process.arch,
      results, approvalRequests, manualCloseBlocks, modelCalls, maxPromptBytes, genericExecutions, clipboardWrites, fileExports, dialogs };
    if (process.env.OYVYO_TAB_SELF_CLOSE_CHAT_REPORT) fs.writeFileSync(process.env.OYVYO_TAB_SELF_CLOSE_CHAT_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (error) { console.error('Native tab self-close chat smoke failed:', error); process.exitCode = 1; }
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
})().catch(error => { console.error('Native tab self-close chat smoke failed:', error); app.exit(1); });
