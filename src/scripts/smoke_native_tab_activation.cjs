/* Actual shared activation/CDP/Rust scope contract. Planner, consent, assessor
 * and pinned flag are fixtures; production chat/UI scope transfer is not wired. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-tab-activation-')); app.setPath('userData', temp);
const { pageToolsDispatcher } = require('../../dist/tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime, createTab, switchToTab, closeTabAndWait, activateTabForTask, getActiveTabIdForWindow, getTabDomainWindowId , resetBrowserTabsForTests} = require('../../dist/main/tabs');
const { windowContextRegistry } = require('../../dist/profiles/window_context_registry');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { BrowserManager } = require('../../dist/core/browser_manager');
const { AgentPrivateInputs } = require('../../dist/security/agent_private_input');
const { browserToolCommandDigest } = require('../../dist/tools/browser_task_contracts');
const { nativeToolObservationDigest } = require('../../dist/tools/native_tool_observation');
let owner, manager, client, server, busy = false, command, modelCalls = 0, admitted = 0, lastReceipt, afterAdmission;
async function loaded(contents) {
  if (!contents.isLoading()) return;
  await new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Controlled tab did not finish loading')), 10000);
    contents.once('did-stop-loading', () => { clearTimeout(timer); resolve(); }); });
}
(async () => {
  try {
    await app.whenReady();
    server = http.createServer((request, response) => {
      if (request.url !== '/api/chat') { response.setHeader('content-type', 'text/html'); response.end(`<title>Controlled ${request.url === '/' ? 'source' : 'destination'}</title><p>Public ${request.url === '/' ? 'source' : 'destination'} state</p>`); return; }
      request.resume(); request.on('end', () => { modelCalls++; response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify({ message: { content: JSON.stringify({ action_type: 'native_tool', target_id: null, x: null, y: null, value: JSON.stringify(command), thought: 'The requested destination tab becomes active', effect_dependency: 'independent' }) }, done: true })); });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${server.address().port}`, profile = { id: 'activation-profile', partition: 'persist:activation-profile', status: 'active' };
    owner = new BrowserWindow({ show: false, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const windowId = `window-${owner.id}`;
    windowContextRegistry.bindWindow(owner, profile); assert.ok(windowContextRegistry.activateWindow(owner, profile));
    registerTabsRuntime({ getMainWindow: () => owner, getWindowById: id => id === windowId ? owner : null, isBusy: () => busy,
      getBrowserManager: () => manager, getBrowserSession: partition => session.fromPartition(partition) });
    assert.equal(getTabDomainWindowId(), windowId);
    const sourceId = await createTab(endpoint, profile, { targetWindowId: windowId, activation: 'foreground' });
    assert.ok(sourceId); const source = getBrowserTabs().get(sourceId); await loaded(source.view.webContents);
    manager = new BrowserManager();
    manager.setActiveTabProvider(id => { const tab = getBrowserTabs().get(id ?? getActiveTabIdForWindow(windowId)); return tab ? { tabId: tab.id, webContents: tab.view.webContents } : undefined; });
    assert.ok(await manager.attachToTab(sourceId));
    client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: temp } });
    assert.equal((await client.start()).state, 'ready');
    const begin = client.beginNativeToolAction.bind(client);
    client.beginNativeToolAction = async (...args) => { const receipt = await begin(...args); admitted++; lastReceipt = receipt; if (afterAdmission) { const mutate = afterAdmission; afterAdmission = undefined; await mutate(); } return receipt; };
    const results = [];
    for (const variant of ['approved', 'pinned', 'post-activation-navigation', 'declined', 'navigation', 'profile', 'cancelled', 'source-change', 'after-admission-navigation', 'after-admission-profile', 'after-admission-cancelled']) {
      busy = false; pageToolsDispatcher.setAgentStatus(false, 'USER'); assert.equal(switchToTab(sourceId), true); await manager.attachToTab(sourceId);
      const targetId = await createTab(`${endpoint}/${variant}`, profile, { targetWindowId: windowId, activation: 'background' });
      assert.ok(targetId); const target = getBrowserTabs().get(targetId); await loaded(target.view.webContents);
      if (variant === 'pinned') target.isPinned = true;
      const taskId = `activation-${variant}`;
      const inputs = new AgentPrivateInputs({ profileId: profile.id, tabId: sourceId, url: endpoint }); inputs.bindTask(taskId); inputs.watchDestruction(source.view.webContents, () => {});
      const privateValue = `CONTROLLED_PRIVATE_${variant}_9281`;
      const reference = inputs.prepare(`senha="${privateValue}"`).instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)[0];
      const inputAction = { actionId: 'private-fixture', actionType: 'type', targetId: 1, value: reference };
      const inputCommand = { type: 'replaceText', data: { id: 1, text: reference } };
      const inputContext = { taskId, profileId: profile.id, tabId: sourceId, url: endpoint, fieldOrigin: endpoint, destinationOrigin: endpoint, approved: true };
      inputs.resolveCommand(inputAction, inputCommand, inputContext); // Host reference check, no actual typing.
      await client.startTask(taskId, 'Activate the requested tab', false, profile.id, sourceId, 'direct_local_action', 20, [], undefined, windowId);
      const beforePage = await manager.evaluateAgent('({url:location.href,title:document.title,text:document.body.innerText})');
      const observed = await client.observeTask(taskId, { profileId: profile.id, tabId: sourceId, generation: 1, url: beforePage.url, title: beforePage.title, pageText: beforePage.text, fields: [], nodes: [] });
      const scope = { task_id: taskId, profile_id: profile.id, tab_id: sourceId, window_id: windowId, objective_revision: 1, generation: 1, observation_fingerprint: observed.observationFingerprint };
      assert.equal(pageToolsDispatcher.prepareTaskToolContext(scope).capabilities.find(item => item.tool === 'tab_activate').available, false);
      const discovery = pageToolsDispatcher.prepareTaskToolContext(scope, true);
      assert.equal(discovery.capabilities.find(item => item.tool === 'tab_activate').available, true);
      assert.ok(discovery.scopedTabs.includes(targetId));
      const context = { scope, available_tools: ['tab_activate'], scoped_tabs: discovery.scopedTabs };
      command = { tool: 'tab_activate', tab_id: targetId };
      const decision = await client.nextTaskAction(taskId, { profileId: profile.id, tabId: sourceId }, { provider: 'ollama', endpoint, model: 'controlled-activation' }, 5000, undefined, undefined, context);
      assert.equal(decision.kind, 'action'); assert.equal(decision.permission, 'ask');
      await client.resolveTaskActionPermission(taskId, 1, decision.action.actionId, variant !== 'declined');
      const admissions = admitted;
      if (variant === 'navigation') await target.view.webContents.loadURL(`${endpoint}/changed`);
      if (variant === 'profile') windowContextRegistry.bindWebContents(target.view.webContents, { ...profile, id: 'foreign-profile', partition: 'persist:foreign-profile' });
      const controller = new AbortController(); if (variant === 'cancelled') controller.abort();
      if (variant === 'source-change') await manager.evaluateAgent("document.body.textContent = 'Changed source context'");
      if (variant === 'after-admission-navigation') afterAdmission = () => target.view.webContents.loadURL(`${endpoint}/late-changed`);
      if (variant === 'after-admission-profile') afterAdmission = async () => windowContextRegistry.bindWebContents(target.view.webContents, { ...profile, id: 'foreign-profile', partition: 'persist:foreign-profile' });
      if (variant === 'after-admission-cancelled') afterAdmission = async () => controller.abort();
      busy = true; pageToolsDispatcher.setAgentStatus(true, 'AI');
      assert.equal((await pageToolsDispatcher.executeCommand('set-zoom', source.view.webContents, { zoomLevel: 2 })).status, 'error');
      const result = await pageToolsDispatcher.executeTaskTool({ context, action: decision.action, authority: client, signal: controller.signal,
        isCurrent: async () => getActiveTabIdForWindow(windowId) === sourceId && !controller.signal.aborted && JSON.stringify(await manager.evaluateAgent('({url:location.href,title:document.title,text:document.body.innerText})')) === JSON.stringify(beforePage) });
      if (!['approved', 'pinned', 'post-activation-navigation'].includes(variant)) {
        assert.ok(['denied', 'cancelled'].includes(result.executionStatus)); assert.equal(getActiveTabIdForWindow(windowId), sourceId);
        assert.equal(admitted, admissions + Number(variant.startsWith('after-admission-')));
        await client.cancelTask(taskId); results.push({ variant, noPhysicalActivation: true, deniedBeforeRustAdmission: !variant.startsWith('after-admission-'), deniedAfterAdmissionBeforePhysicalEffect: variant.startsWith('after-admission-') });
      } else {
        assert.equal(result.executionStatus, 'dispatched'); assert.equal(getActiveTabIdForWindow(windowId), targetId);
        if (variant === 'post-activation-navigation') await target.view.webContents.loadURL(`${endpoint}/current-destination`);
        const request = { before: scope, actionId: decision.action.actionId, commandSha256: browserToolCommandDigest(command) };
        const packet = pageToolsDispatcher.observeTaskTabTransition(request);
        assert.equal(packet.state.kind, 'tabs'); assert.equal(packet.state.active_tab_id, targetId);
        await client.recordTaskActionResult(taskId, 1, decision.action, 'Actual shared activation dispatched; independent inventory required', endpoint, false, 'dispatched');
        const receipt = await client.transitionTaskTab(decision.action, packet);
        inputs.rebindAfterTabTransition(receipt, target.view.webContents.getURL(), target.view.webContents, () => {});
        assert.throws(() => inputs.resolveCommand(inputAction, inputCommand, { ...inputContext, tabId: targetId }));
        assert.ok(!inputs.sanitizeText(privateValue).includes(privateValue));
        await manager.attachToTab(targetId); assert.equal(manager.getCurrentTabId(), targetId); assert.equal(manager.getCurrentProfileId(), profile.id);
        const after = await manager.evaluateAgent('({url:location.href,title:document.title,text:document.body.innerText})');
        assert.ok(after.text.includes('Public destination state'));
        const currentPacket = pageToolsDispatcher.observeTaskTabTransition(request);
        const current = await client.observeTask(taskId, { profileId: profile.id, tabId: targetId, generation: 2, url: after.url, title: after.title, pageText: after.text, fields: [], nodes: [], nativeTool: currentPacket });
        const native = nativeToolObservationDigest(currentPacket), evidence = [{ generation: 2, source: 'page_observation', fingerprint: current.observationFingerprint }, { generation: 2, source: 'native_tool_observation', fingerprint: native }];
        await client.assessTaskEffect({ taskId, objectiveRevision: 1, actionId: decision.action.actionId, beforeGeneration: 1, afterGeneration: 2, effect: 'confirmed', impact: 'nonblocking', assessor: 'local_reasoning', uncertainty: null,
          evidence: [{ generation: 1, source: 'page_observation', fingerprint: observed.observationFingerprint }, ...evidence] });
        assert.equal((await client.assessTaskCompletion({ taskId, objectiveRevision: 1, generation: 2, observationFingerprint: current.observationFingerprint, completed: true, status: 'complete', assessor: 'local_reasoning', quote: null,
          explanation: 'Controlled independent native inventory confirms the requested target is active', evidence })).state.status, 'Completed');
        busy = false; pageToolsDispatcher.setAgentStatus(false, 'USER'); switchToTab(sourceId); await manager.attachToTab(sourceId);
        assert.equal(await activateTabForTask(scope, targetId, lastReceipt, () => true), 'denied'); assert.equal(getActiveTabIdForWindow(windowId), sourceId);
        results.push({ variant, actualSharedActivation: true, actualIsolatedDestinationCdp: true, actualRustScopeAndAssessments: true, originalPrivateReferenceRejected: true, physicalReceiptReplayDenied: true, freshDestinationAfterPublicNavigation: variant === 'post-activation-navigation' });
      }
      inputs.clear(); busy = false; pageToolsDispatcher.setAgentStatus(false, 'USER');
      if (variant.endsWith('profile')) windowContextRegistry.bindWebContents(target.view.webContents, profile);
      if (variant === 'source-change') await manager.evaluateAgent("document.body.textContent = 'Public source state'");
      await closeTabAndWait(targetId, { includePinned: true, forceClose: true, applyLastTabPolicy: false });
    }
    const report = { passed: true, actualElectronSharedActivation: true, actualRustAuthorityAndSdk: true, actualBrowserManagerCdp: true, tabsCreatedByProductionService: true,
      fixturePlanner: true, fixtureConsent: true, fixtureAssessor: true, pinnedFlagIsFixture: true, privateResolutionHostOnlyNoTyping: true,
      productionChatScopeTransferIntegrated: false, defaultChatDiscoveryWithholdsActivation: true, renderedUiVerified: false, installedReleaseAttested: false,
      platform: process.platform, arch: process.arch, modelCalls, admitted, results };
    if (process.env.OYVYO_TAB_ACTIVATION_REPORT) fs.writeFileSync(process.env.OYVYO_TAB_ACTIVATION_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } finally {
    busy = false; pageToolsDispatcher.setAgentStatus(false, 'USER');
    await manager?.disconnect().catch(() => {}); await client?.stop(1500).catch(() => {});
    for (const tab of getBrowserTabs().values()) if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close({ waitForBeforeUnload: false });
    resetBrowserTabsForTests(); if (owner && !owner.isDestroyed()) owner.destroy();
    if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.quit();
  }
})().catch(error => { console.error(error); app.exit(1); });
