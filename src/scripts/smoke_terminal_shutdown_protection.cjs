/* Owned bounded shutdown protection through an actual Electron window-all-closed event.
 * Planner/assessors/approval/physical close are fixtures; not app.shutdown/coordinators/persistence. */
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
const { agentShutdownBarrier } = require('../../dist/main/agent_shutdown_barrier');
let finishProtected, finishOrdinary, drainPromise, resolveDrainStarted, ordinaryAck = false, protectedGoalSettled = false, protectedCancels = 0, ordinaryCancels = 0, teardownCalls = 0;
const drainStarted = new Promise(resolve => { resolveDrainStarted = resolve; });
app.on('window-all-closed', () => {
 if (!finishProtected || drainPromise) return;
 drainPromise = agentShutdownBarrier.runAfterDrain(async () => {
  assert.ok(protectedGoalSettled); assert.ok(ordinaryAck); assert.equal(protectedCancels,0);
  teardownCalls++; await client.stop(1500);
 });
 resolveDrainStarted();
});
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-terminal-shutdown-protection-')); app.setPath('userData', temp);
const { createTab, closeTabAndWait, registerTabsRuntime, getBrowserTabs, getTabDomainWindowId, setTabPreferences, captureTerminalWindowClose , resetBrowserTabsForTests} = require('../../dist/main/tabs');
const { windowContextRegistry } = require('../../dist/profiles/window_context_registry');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
let owner, server, client, currentTabId; const witnesses = [], owners = [];
process.on('uncaughtException', error => { console.error(error); app.exit(1); });
(async () => {
 try {
  await app.whenReady();
  server = http.createServer((request, response) => {
   response.setHeader('content-type', request.url === '/api/chat' ? 'application/json' : 'text/html');
   if (request.url !== '/api/chat') { response.end('<title>Controlled before document</title><p>Public terminal fixture</p>'); return; }
   let body = ''; request.on('data', chunk => { body += chunk; }); request.on('end', () => {
    try { JSON.parse(body); response.end(JSON.stringify({ message: { content: JSON.stringify({ action_type: 'native_tool', target_id: null, x: null, y: null,
     value: JSON.stringify({ tool: 'tab_close', tab_id: currentTabId }), thought: 'Original window and its tab are closed', effect_dependency: 'independent' }) }, done: true })); }
    catch { response.statusCode = 500; response.end('{}'); }
   });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const endpoint = `http://127.0.0.1:${server.address().port}`;
  client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: temp } });
  assert.equal((await client.start()).state, 'ready');
  const profile = { id: 'terminal-profile', partition: 'persist:terminal-profile', status: 'active' };
  registerTabsRuntime({ getMainWindow: () => owner, getWindowById: id => owners.find(w => `window-${w.id}` === id) ?? null, isBusy: () => false, getBrowserSession: partition => session.fromPartition(partition) });
  const results = [];
  for (const mode of ['complete']) {
   const closed=mode!=='uncertain',effectConfirmed=['complete','pending'].includes(mode);
   owner = new BrowserWindow({ show: false, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } }); owners.push(owner);
   const windowId = `window-${owner.id}`; windowContextRegistry.bindWindow(owner, profile); assert.ok(windowContextRegistry.activateWindow(owner, profile)); getTabDomainWindowId();
   currentTabId = createTab(endpoint, profile, { id: `terminal-actual-${closed}`, targetWindowId: windowId, activation: 'foreground' }); assert.ok(currentTabId);
   const contents = getBrowserTabs().get(currentTabId).view.webContents;
   if (contents.isLoading()) await new Promise(resolve => contents.once('did-stop-loading', resolve));
   const taskId = `terminal-actual-task-${mode}`;
   await client.startTask(taskId, mode==='pending'?'Close this last window and provide a response summarizing the public source':'Close this last window', false, profile.id, currentTabId, 'direct_local_action', 40, [], undefined, windowId);
   // Only the real live BEFORE page is sent; no document is fabricated after closing.
   const page = await contents.executeJavaScript('({title:document.title,text:document.body.innerText})');
   const observation = await client.observeTask(taskId, { profileId: profile.id, tabId: currentTabId, generation: 1, url: contents.getURL(), title: page.title, pageText: page.text, fields: [], nodes: [] });
   const scope = { task_id: taskId, profile_id: profile.id, tab_id: currentTabId, window_id: windowId, objective_revision: 1, generation: 1, observation_fingerprint: observation.observationFingerprint };
   const context = { scope, available_tools: ['tab_close'], scoped_tabs: [currentTabId] };
   const decision = await client.nextTaskAction(taskId, { profileId: profile.id, tabId: currentTabId }, { provider: 'ollama', endpoint, model: 'fixture-terminal' }, 5000, undefined, undefined, context);
   assert.equal(decision.kind, 'action'); await client.resolveTaskActionPermission(taskId, 1, decision.action.actionId, true);
   const dispatch = await client.beginNativeToolAction(context, decision.action); setTabPreferences({ lastTabPolicy: 'close-window' }, profile.id);
   const witness = captureTerminalWindowClose(scope, dispatch); assert.ok(witness); witnesses.push(witness);
   const preparation = await client.recordTerminalWindowClose(decision.action, witness.preparation); assert.equal(preparation.closed, false); assert.equal(preparation.state.status, 'Executing');
   await client.startTask('ordinary-drain-fixture','Wait for cancellation',false,profile.id,'ordinary-controlled-tab','direct_local_action',40);
   finishOrdinary=agentShutdownBarrier.track(()=>{
    ordinaryCancels++; void client.cancelTask('ordinary-drain-fixture').then(state=>{assert.equal(state.status,'Cancelled');ordinaryAck=true;}).finally(()=>finishOrdinary());
   }); assert.ok(finishOrdinary);
   finishProtected=agentShutdownBarrier.track(()=>{protectedCancels++;void client.cancelTask(taskId);});assert.ok(finishProtected);
   const protection=finishProtected.protectTerminal(5000);assert.ok(protection);

   assert.equal(contents.isDestroyed(), false); assert.equal(owner.isDestroyed(), false);
   if (closed) { assert.equal(await closeTabAndWait(currentTabId, { applyLastTabPolicy: false }), true); owner.destroy(); }
   let startedTimer;
   try {await Promise.race([drainStarted,new Promise((_,reject)=>{startedTimer=setTimeout(()=>reject(new Error('No native window-all-closed drain event')),1000);})]);} finally {clearTimeout(startedTimer);}
   assert.ok(agentShutdownBarrier.isDraining);assert.equal(protection.signal.aborted,false);assert.equal(protectedCancels,0);assert.equal(teardownCalls,0);
   assert.equal(finishProtected.protectTerminal(30000),undefined);assert.equal(agentShutdownBarrier.track(()=>{}),undefined);

   const after = witness.readback(); assert.ok(after);
   const receipt = await client.recordTerminalWindowClose(decision.action, after);
   assert.equal(receipt.closed, closed); assert.equal(receipt.state.status, 'Executing'); assert.equal(receipt.state.step_count, preparation.state.step_count);
   assert.deepEqual(await client.recordTerminalWindowClose(decision.action, after), receipt);
   const blocked = await client.request('agent_next_action', { task_id: taskId }); assert.equal(blocked.type, 'agent_rejected'); assert.equal(blocked.payload.code, 'terminal_window_reconciliation_required');
   const effect={kind:'effect',assessor:'local_reasoning',effect:effectConfirmed?'confirmed':'uncertain',impact:effectConfirmed?'nonblocking':'uncertain',uncertainty:effectConfirmed?null:'causal_attribution'};
   const assessed=await client.assessTerminalWindowClose(decision.action,after,effect);assert.equal(assessed.operational_status,closed?'succeeded':'unknown');assert.equal(assessed.state.active_url,'');
   assert.deepEqual(await client.assessTerminalWindowClose(decision.action,after,effect),assessed);
   if(!effectConfirmed)await assert.rejects(client.assessTerminalWindowClose(decision.action,after,{kind:'goal',assessor:'local_reasoning',status:'complete',next_requirement:null}));
   const goal={kind:'goal',assessor:'local_reasoning',status:mode==='complete'?'complete':mode==='pending'?'pending':'uncertain',next_requirement:mode==='pending'?{kind:'action',missing_delivery:'Requested summary is absent',next_step:'Produce the requested summary from the observed public source'}:null};
   const reconciled=await client.assessTerminalWindowClose(decision.action,after,goal);assert.equal(reconciled.state.status,mode==='complete'?'Completed':'Suspended');assert.equal(reconciled.state.step_count,preparation.state.step_count);
   if(mode!=='complete')assert.equal(reconciled.state.suspension_reason,'native_scope_reconciliation');
   assert.deepEqual(await client.assessTerminalWindowClose(decision.action,after,goal),reconciled);
   await assert.rejects(client.assessTerminalWindowClose(decision.action,after,effect));
   results.push({mode,actualOriginalViewDestroyed:contents.isDestroyed(),actualOriginalWindowDestroyed:owner.isDestroyed(),rustRecordedClosed:receipt.closed,operationalStatus:assessed.operational_status,
    effect:assessed.effect,goalStatus:reconciled.status,taskCompleted:reconciled.state.status==='Completed',taskSuspended:reconciled.state.status==='Suspended',stepCountPreserved:true,afterPageObservationSent:false});
   protectedGoalSettled=true; witness.dispose(); finishProtected(); await drainPromise;
   assert.equal(client.status.state,'stopped');assert.equal(teardownCalls,1);assert.equal(ordinaryCancels,1);assert.equal(protectedCancels,0);assert.equal(agentShutdownBarrier.isDraining,false);

   if (!closed) { assert.equal(await closeTabAndWait(currentTabId, { applyLastTabPolicy: false }), true); owner.destroy(); }
  }
  const report = { passed: true, actualRustAdmissionAndTerminalRecord: true, actualElectronOriginalWindowAndView: true, productionPhysicalCollector: true,
   fixturePlanner: true, fixtureApproval: true, fixturePhysicalCloseRequest: true, productionChatAndExecutorNotExercised: true,
   terminalAssessmentContractExercised: true, fixtureAssessors: true,
   actualWindowAllClosedTriggeredDrain: true, actualSidecarStoppedAfterGoal: true, ordinaryRustTaskCancelledBeforeTeardown: ordinaryAck,
   boundedOwnedProtection: true, teardownCalls, protectedCancels, ordinaryCancels, ordinaryTaskUsesControlledScopeWithoutBrowserMutation: true, productionAssessmentRoutingNotExercised: true, appShutdownNotExercised: true, persistenceNotExercised: true, renderedUiVerified: false, results,
   platform: process.platform, arch: process.arch, acceptance: 'not-attested' };
  if (process.env.OYVYO_TERMINAL_PROTECTION_REPORT) fs.writeFileSync(process.env.OYVYO_TERMINAL_PROTECTION_REPORT, JSON.stringify(report, null, 2)+'\n'); console.log(JSON.stringify(report));
 } catch (error) { console.error('Terminal shutdown protection smoke failed:', error); process.exitCode = 1; }
 finally { finishProtected?.(); finishOrdinary?.(); if(drainPromise)await drainPromise.catch(()=>{}); for (const witness of witnesses) witness.dispose(); if (client) await client.stop(1500); for (const tab of getBrowserTabs().values()) if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close({ waitForBeforeUnload: false }); resetBrowserTabsForTests(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false }); for (const window of owners) if (!window.isDestroyed()) window.destroy(); if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0); }
})().catch(error => { console.error(error); app.exit(1); });
