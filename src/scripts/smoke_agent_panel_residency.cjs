/* Real Electron windows/preload/trusted IPC/registry/model manager/native Qwen.
 * Synthetic shell, controlled extension wiring; not installed/full main UI. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const output = path.resolve(process.env.OYVYO_PANEL_REPORT_DIR || '.local/evidence/complete-agent-architecture/agent-panel-residency');
fs.mkdirSync(output, { recursive: true }); assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const binary = process.env.OYVYO_SIDECAR_PATH; assert.ok(binary && fs.existsSync(binary));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-panels-')); app.setPath('userData', root);
app.on('window-all-closed', () => {});
const { windowContextRegistry: registry } = require('../../dist/profiles/window_context_registry');
const { registerIpcHandlers } = require('../../dist/main/ipc');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { EmbeddedModels } = require('../../dist/ai/embedded_models');
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), acceptance: 'not-attested',
  scriptSha256: hash(__filename), candidateSha256: hash(binary), actualElectronPreloadIpcRegistryModelManagerAndQwen: true,
  syntheticShellAndExtensionWiring: true, actualFullMainOrRenderedProductUi: false, noQualityOrResourceBaselineClaim: true,
  compiledSha256: Object.fromEntries(['dist/profiles/window_context_registry.js','dist/main/agent_panel_residency.js','dist/main/ipc.js','dist/main/chat.js','dist/ai/embedded_models.js','dist/preload.js','dist/core/rust_sidecar_client.js'].map(p => [p, hash(p)])),
  criteria: ['closing one of normal/private windows preserves the other and actual Qwen without reload', 'unregistered or malformed IPC cannot close another panel', 'main frame navigation retires its owner', 'real renderer crash retires only its owner', 'physical last window destruction closes aggregate residence'] };
fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
const save = () => fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
let client, embedded; const windows = [], operations = [], panelStates = [], layaPanelNotifications = [];
async function create(id, partition, registered = true) {
  const window = new BrowserWindow({ show: false, webPreferences: { preload: path.resolve('dist/preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, partition } });
  windows.push(window);
  const context = { id, partition, name: 'Public panel fixture', status: 'active', isDefault: false };
  if (registered) registry.bindWindow(window, context);
  await window.loadURL('data:text/html,<title>Public panel fixture</title><main>Panel lifecycle fixture</main>');
  if (registered) assert.equal(registry.activateWindow(window), true);
  assert.equal(await window.webContents.executeJavaScript('typeof window.electronBrowser.setChatOpen'), 'function');
  return window;
}
const invoke = (window, value) => window.webContents.executeJavaScript(`window.electronBrowser.setChatOpen(${JSON.stringify(value)})`);
const once = (emitter, event) => new Promise(resolve => emitter.once(event, resolve));
(async () => {
  let exit = 0;
  try {
    await app.whenReady();
    client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
    const request = client.request.bind(client); client.request = (...args) => { operations.push(args[0]); return request(...args); };
    assert.equal((await client.start()).state, 'ready');
    embedded = new EmbeddedModels({ getSidecar: () => client });
    const setChatOpen = embedded.setChatOpen.bind(embedded);
    embedded.setChatOpen = open => { panelStates.push(open); setChatOpen(open); };
    const extensions = { embeddedModels: embedded, layaDecisionClient: { setChatOpen: open => layaPanelNotifications.push(open) } };
    const a = await create('panel-normal', 'persist:panel-normal'), b = await create('panel-private', 'private-panel-fixture');
    const foreign = await create('unregistered', 'unregistered-panel-fixture', false);
    registerIpcHandlers({ getMainWindow: () => a, getExtensions: () => extensions });
    assert.deepEqual(await invoke(a, true), { success: true, state: 'warming' });
    assert.deepEqual(await invoke(b, true), { success: true, state: 'warming' });
    assert.equal(await embedded.ensureReady(), true);
    const at = operations.length;
    assert.deepEqual(await invoke(a, false), { success: true, state: 'active_elsewhere' });
    assert.equal(embedded.isChatActive(), true); await embedded.unload();
    assert.equal(operations.slice(at).includes('model_unload'), false);
    const reply = await embedded.chat({ messages: [{ role: 'user', content: 'Return exactly {"ready":true}.' }], format: 'json', schema: { type: 'object', properties: { ready: { type: 'boolean', const: true } }, required: ['ready'], additionalProperties: false }, options: { max_tokens: 32, temperature: 0 } });
    assert.equal(JSON.parse(reply.response).ready, true);
    assert.equal(operations.slice(at).includes('model_load'), false);
    report.normalClosePreservedPrivatePanelAndActualQwenWithoutReload = true;
    assert.deepEqual(await invoke(foreign, false), { success: false, error: 'UNAUTHORIZED_SENDER' });
    assert.deepEqual(await invoke(b, 'false'), { success: false, error: 'INVALID_ARGUMENT' });
    assert.equal(embedded.isChatActive(), true); assert.deepEqual(panelStates, [true]); report.invalidCallersDidNotCloseOtherPanel = true;
    await b.loadURL('data:text/html,<title>Public next shell</title>Next shell');
    assert.equal(embedded.isChatActive(), false); report.navigationRetiredOnlyRemainingOwner = true;
    assert.deepEqual(await invoke(b, true), { success: true, state: 'warming' });
    assert.deepEqual(await invoke(a, true), { success: true, state: 'warming' });
    const crashed = once(b.webContents, 'render-process-gone'); b.webContents.forcefullyCrashRenderer(); await crashed;
    assert.equal(embedded.isChatActive(), true); report.rendererCrashPreservedOtherPanel = true;
    a.destroy(); assert.equal(embedded.isChatActive(), false); report.lastPhysicalOwnerDestroyed = true;
    assert.deepEqual(panelStates, [true, false, true, false]);
    // Laya is an observer fixture here. This checks notification wiring only,
    // never real permanent ONNX-session residency or unload behavior.
    assert.deepEqual(layaPanelNotifications, panelStates);
    const c = await create('registry-normal', 'persist:registry-normal');
    const d = await create('registry-private', 'private-registry-fixture');
    await invoke(c, true); await invoke(d, true);
    registry.unbindWindow(c);
    assert.equal(embedded.isChatActive(), true);
    registry.beginWindowClose(d); registry.cancelWindowClose(d);
    assert.equal(embedded.isChatActive(), true);
    registry.unbindWindow(d);
    // No renderer IPC/anyOpen read between invalidation and this assertion.
    assert.equal(embedded.isChatActive(), false);
    assert.equal(d.isDestroyed(), false);
    assert.deepEqual(await invoke(d, true), { success: false, error: 'UNAUTHORIZED_SENDER' });
    const context = { id: 'registry-private', partition: 'private-registry-fixture', name: 'Public fixture', status: 'active', isDefault: false };
    registry.bindWindow(d, context); registry.activateWindow(d);
    assert.equal(embedded.isChatActive(), false);
    await invoke(d, true); assert.equal(embedded.isChatActive(), true);
    registry.bindWebContents(d.webContents, { ...context, status: 'pending-deletion' });
    assert.equal(embedded.isChatActive(), false);
    report.registryInvalidation = { immediateLastOwnerReleaseWithoutRendererMessage: true, otherPrivateOwnerPreserved: true,
      reversibleCloseVetoPreserved: true, rendererStillAliveAfterUnbind: true, staleCallerRefused: true,
      reactivationRequiresFreshOpen: true, senderProfileInactivationRetiresOwner: true };
    assert.deepEqual(layaPanelNotifications, panelStates);
    await embedded.unload(); await client.stop(5000);
    report.panelStates = panelStates; report.operations = operations;
    report.completed = true; report.passed = true; save(); console.log(JSON.stringify(report));
  } catch (error) { exit = 1; report.passed = false; report.error = String(error.stack || error); save(); console.error(error.message); }
  finally {
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
    await embedded?.unload(true).catch(() => {}); await client?.stop(5000).catch(() => {});
    save(); fs.rmSync(root, { recursive: true, force: true }); app.exit(exit);
  }
})();
