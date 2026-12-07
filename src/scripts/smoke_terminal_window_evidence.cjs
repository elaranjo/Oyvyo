/* Physical collector only: admission receipt and close requests are fixtures.
 * No terminal agent command, sidecar task result, app shutdown or rendered UI claim. */
const { app, BrowserWindow, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), assert = require('node:assert/strict');
app.on('window-all-closed', () => {}); // Keep the isolated evidence process alive between owners.
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-terminal-window-evidence-')); app.setPath('userData', temp);
const { captureTerminalWindowClose } = require('../../dist/main/tabs');
const { confirmsTerminalWindowClose, isTerminalWindowCloseEvidence } = require('../../dist/tools/terminal_window_close');
const { browserToolCommandDigest } = require('../../dist/tools/browser_task_contracts');
const { createTab, registerTabsRuntime, getBrowserTabs, getTabDomainWindowId, setTabPreferences, closeTabAndWait, navigateTab , resetBrowserTabsForTests} = require('../../dist/main/tabs');
const { windowContextRegistry } = require('../../dist/profiles/window_context_registry');
let server; const owners = [], witnesses = [];
process.on('uncaughtException', error => { console.error(error); app.exit(1); });
(async () => {
 try {
  await app.whenReady();
  server = http.createServer((_req, response) => { response.setHeader('content-type', 'text/html'); response.end('<title>Controlled terminal fixture</title><p>No private content</p>'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  const profile = { id: 'terminal-profile', partition: 'persist:terminal-profile', status: 'active' };
  let owner, windowId;
  registerTabsRuntime({ getMainWindow: () => owner, getWindowById: id => owners.find(w => `window-${w.id}` === id) ?? null, isBusy: () => false, getBrowserSession: partition => session.fromPartition(partition) });
  const results = [];
  for (const variant of ['closed', 'recreated', 'navigated', 'policy-changed', 'foreign-profile', 'disposed']) {
   owner = new BrowserWindow({ show: false, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } }); owners.push(owner);
   windowId = `window-${owner.id}`; windowContextRegistry.bindWindow(owner, profile); assert.ok(windowContextRegistry.activateWindow(owner, profile));
   // Initialize the production domain for this owner before its actual tab creation.
   getTabDomainWindowId();
   const tabId = createTab(url, profile, { id: `terminal-${variant}`, targetWindowId: windowId, activation: 'foreground' }); assert.ok(tabId);
   const source = getBrowserTabs().get(tabId), contents = source.view.webContents;
   if (contents.isLoading()) await new Promise(resolve => contents.once('did-stop-loading', resolve));
   const scope = { task_id: `task-${variant}`, profile_id: profile.id, window_id: windowId, tab_id: tabId, objective_revision: 1, generation: 1, observation_fingerprint: 'a'.repeat(64) };
   const receipt = { schema_version: 1, scope, action_id: `close-${variant}`, command_sha256: browserToolCommandDigest({ tool: 'tab_close', tab_id: tabId }), dispatch_authorized: true };
   setTabPreferences({ lastTabPolicy: 'new-tab' }, profile.id); assert.equal(captureTerminalWindowClose(scope, receipt), undefined);
   setTabPreferences({ lastTabPolicy: 'close-window' }, profile.id); assert.equal(captureTerminalWindowClose(scope, { ...receipt, action_id: '' }), undefined);
   const witness = captureTerminalWindowClose(scope, receipt); assert.ok(witness); witnesses.push(witness);
   const prepared = witness.preparation; assert.ok(isTerminalWindowCloseEvidence(prepared)); assert.equal(confirmsTerminalWindowClose(prepared, witness.readback()), false);
   const copy = witness.preparation; copy.before.tab_id = 'forged'; copy.state.tab_ids.length = 0; assert.equal(witness.preparation.before.tab_id, tabId);
   const unrelated = new BrowserWindow({ show: false }); unrelated.destroy();
   assert.equal(confirmsTerminalWindowClose(prepared, witness.readback()), false);
   if (variant === 'navigated') { await navigateTab(tabId, `${url}/changed`); assert.equal(witness.readback(), undefined); }
   if (variant === 'policy-changed') { setTabPreferences({ lastTabPolicy: 'new-tab' }, profile.id); assert.equal(witness.readback(), undefined); setTabPreferences({ lastTabPolicy: 'close-window' }, profile.id); }
   if (variant === 'foreign-profile') {
    windowContextRegistry.bindWebContents(contents, { ...profile, id: 'foreign-profile' }); assert.equal(witness.readback(), undefined); windowContextRegistry.bindWebContents(contents, profile);
   }
   if (variant === 'disposed') { witness.dispose(); assert.equal(witness.readback(), undefined); }
   assert.equal(await closeTabAndWait(tabId, { applyLastTabPolicy: false }), true); assert.ok(contents.isDestroyed());
   if (variant === 'closed') {
    const partial = witness.readback(); assert.ok(partial); assert.equal(partial.state.window_destroyed, false); assert.equal(confirmsTerminalWindowClose(prepared, partial), false);
   }
   if (variant === 'recreated') {
    assert.equal(createTab(url, profile, { id: tabId, targetWindowId: windowId, activation: 'foreground' }), tabId); assert.equal(witness.readback(), undefined);
    const recreatedContents = getBrowserTabs().get(tabId).view.webContents; if (recreatedContents.isLoading()) await new Promise(resolve => recreatedContents.once('did-stop-loading', resolve));
    assert.equal(await closeTabAndWait(tabId, { applyLastTabPolicy: false }), true);
   }
   owner.destroy(); assert.ok(owner.isDestroyed());
   const after = witness.readback();
   const confirmed = Boolean(after && confirmsTerminalWindowClose(prepared, after));
   assert.equal(confirmed, variant === 'closed');
   // Observed identity/policy failure is sticky, including after restoring the registry.
   if (confirmed) { assert.ok(after.state.closing_tab_destroyed); assert.deepEqual(after.state.tab_ids, []); assert.equal(after.state.active_tab_id, null); }
   results.push({ variant, actualSourceDestroyed: true, actualOwnerDestroyed: true, finalPhysicalAbsenceConfirmed: confirmed, taskResultProduced: false }); witness.dispose();
  }
  const report = { passed: true, actualElectronWindowAndTabLifecycle: true, productionTabCreationAndCloseServices: true, physicalReadbackOnly: true,
   receiptAndCloseRequestsAreFixtures: true, noTerminalAgentExecution: true, noSidecarTaskResult: true, noAppShutdown: true, noRenderedUi: true,
   platform: process.platform, arch: process.arch, results, acceptance: 'not-attested' };
  if (process.env.OYVYO_TERMINAL_WINDOW_REPORT) fs.writeFileSync(process.env.OYVYO_TERMINAL_WINDOW_REPORT, JSON.stringify(report, null, 2)+'\n'); console.log(JSON.stringify(report));
 } catch (error) { console.error('Terminal window evidence smoke failed:', error); process.exitCode = 1; }
 finally { for (const witness of witnesses) witness.dispose(); for (const tab of getBrowserTabs().values()) if (!tab.view.webContents.isDestroyed()) tab.view.webContents.close({ waitForBeforeUnload: false }); resetBrowserTabsForTests(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false }); for (const owner of owners) if (!owner.isDestroyed()) owner.destroy(); if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0); }
})().catch(error => { console.error(error); app.exit(1); });
