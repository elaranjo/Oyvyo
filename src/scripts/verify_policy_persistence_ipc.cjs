/* Real Electron preload/IPC and policy service; storage failures are synthetic. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-policy-ipc-')); app.setPath('userData', root); app.on('window-all-closed', () => {});
const { windowContextRegistry: registry } = require('../profiles/window_context_registry');
const { registerIpcHandlers } = require('../main/ipc');
const { configureAgentDataPolicies, getAgentDataPolicies, registerAgentDataPolicyManifest } = require('../security/agent_data_policy');
const { guardedImageRequest } = require('../security/guarded_image_request');
const { ProfileStorageFactory } = require('../profiles/storage_factory');
const reportPath = process.env.OYVYO_POLICY_REPORT; assert(reportPath && !fs.existsSync(reportPath));
let window, release, failGrant = true, stored = false, calls = 0;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
(async () => {
  let code = 0;
  try {
    await app.whenReady();
    const partition = 'persist:synthetic-policy', context = { id: 'synthetic-policy', partition, name: 'Fixture', status: 'active', isDefault: false };
    configureAgentDataPolicies({ openStore: async () => ({ read: async () => ({ allowRemoteScreenshots: stored }), write: async value => {
      if (value.allowRemoteScreenshots && failGrant) { await new Promise(resolve => { release = resolve; }); throw new Error('SYNTHETIC_PRIVATE_STORAGE_ERROR'); }
      stored = value.allowRemoteScreenshots;
    } }) });
    window = new BrowserWindow({ show: false, webPreferences: { preload: path.resolve('dist/preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, partition } });
    await window.loadURL('data:text/html,<title>Policy IPC fixture</title>'); registry.bindWindow(window, context); assert(registry.activateWindow(window));
    registerIpcHandlers({ getMainWindow: () => window, getExtensions: () => null });
    const codeFor = allow => `(async()=>{const s=await window.electronBrowser.getSettings();return window.electronBrowser.updateSettings({...s.settings,allowRemoteScreenshotAnalysis:${allow}})})()`;
    const collision = path.join(root, `settings.json.${process.pid}.tmp`);
    try {
      fs.mkdirSync(collision);
      const failedSettings = await window.webContents.executeJavaScript(codeFor(true));
      assert.deepEqual(failedSettings, { success: false, error: 'SETTINGS_PERSISTENCE_FAILED' });
      assert.equal(getAgentDataPolicies().current(context).allowRemoteScreenshots, false); assert.equal(stored, false); assert.equal(release, undefined);
    } finally { fs.rmSync(collision, { recursive: true, force: true }); }
    const pending = window.webContents.executeJavaScript(codeFor(true));
    const deadline = Date.now() + 10000; while (!release) { assert(Date.now() < deadline); await delay(10); }
    assert.equal(getAgentDataPolicies().current(context).allowRemoteScreenshots, false);
    await assert.rejects(guardedImageRequest({ signal: new AbortController().signal, timeoutMs: 1000,
      isCurrent: async () => getAgentDataPolicies().current(context).allowRemoteScreenshots,
      request: async () => { calls++; return 'unexpected'; } }), error => error.name === 'AbortError');
    release(); const failed = await pending;
    assert.deepEqual(failed, { success: false, error: 'SCREENSHOT_POLICY_PERSISTENCE_FAILED' });
    assert.equal(getAgentDataPolicies().current(context).allowRemoteScreenshots, false); assert.equal(stored, false); assert.equal(calls, 0);
    failGrant = false; const granted = await window.webContents.executeJavaScript(codeFor(true));
    assert.equal(granted.success, true); assert.equal(getAgentDataPolicies().current(context).allowRemoteScreenshots, true); assert.equal(stored, true);
    try {
      fs.mkdirSync(collision);
      const failedRevocationSettings = await window.webContents.executeJavaScript(codeFor(false));
      assert.deepEqual(failedRevocationSettings, { success: false, error: 'SETTINGS_PERSISTENCE_FAILED' });
      assert.equal(getAgentDataPolicies().current(context).allowRemoteScreenshots, false); assert.equal(stored, false);
    } finally { fs.rmSync(collision, { recursive: true, force: true }); }
    const revoked = await window.webContents.executeJavaScript(codeFor(false));
    assert.equal(revoked.success, true); assert.equal(getAgentDataPolicies().current(context).allowRemoteScreenshots, false); assert.equal(stored, false);
    registerAgentDataPolicyManifest();
    const baseDir = path.join(root, 'profiles-real'), disk = new ProfileStorageFactory({ baseDir });
    configureAgentDataPolicies(disk);
    assert.equal((await window.webContents.executeJavaScript(codeFor(true))).success, true);
    assert.equal((await window.webContents.executeJavaScript(codeFor(false))).success, true);
    const policyFile = disk.getStoreFilePath(context.id, 'agent-data-policy');
    assert.equal(JSON.parse(fs.readFileSync(`${policyFile}.bak`, 'utf8')).data.allowRemoteScreenshots, true);
    fs.writeFileSync(policyFile, '{synthetic-corruption');
    configureAgentDataPolicies(new ProfileStorageFactory({ baseDir }));
    const restored = await window.webContents.executeJavaScript('window.electronBrowser.getSettings()');
    assert.equal(restored.success, true); assert.equal(restored.settings.allowRemoteScreenshotAnalysis, false);
    assert.equal(fs.readFileSync(policyFile, 'utf8'), '{synthetic-corruption');
    for (const identity of [{kind:'agent-data-policy',profileId:'another-profile'}, {kind:'other-policy',profileId:context.id}]) {
      const foreign = JSON.stringify({schemaVersion:1,...identity,updatedAt:new Date().toISOString(),data:{allowRemoteScreenshots:true}});
      fs.writeFileSync(policyFile, foreign);
      configureAgentDataPolicies(new ProfileStorageFactory({ baseDir }));
      const mismatched = await window.webContents.executeJavaScript('window.electronBrowser.getSettings()');
      assert.equal(mismatched.success, true); assert.equal(mismatched.settings.allowRemoteScreenshotAnalysis, false);
      assert.equal(fs.readFileSync(policyFile, 'utf8'), foreign);
    }
    const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const report = { passed: true, actualElectronPreloadAndIpc: true, actualPolicyAndGuard: true, storageFixture: true, modelOrImageSent: false,
      settingsFailureCannotGrant: true, revocationSurvivesSettingsFailure: true, pendingAndFailedGrantDenied: true, failedErrorSanitized: true, successfulGrantAndRevocation: true,
      realProfileStorageRecreated: true, corruptRevocationDoesNotRestoreOldGrant: true, mismatchedPolicyEnvelopeDenied: true,
      sourceSha256: Object.fromEntries(['src/scripts/verify_policy_persistence_ipc.cjs','src/security/agent_data_policy.ts','src/profiles/storage_factory.ts','src/profiles/store_manifest_registry.ts','src/main/ipc.ts'].map(file => [file, sha(file)])) };
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); console.log(JSON.stringify(report));
  } catch (error) { code = 1; console.error(error); }
  finally { if (window && !window.isDestroyed()) window.destroy(); registry.clear(); fs.rmSync(root, { recursive: true, force: true }); app.exit(code); }
})();
