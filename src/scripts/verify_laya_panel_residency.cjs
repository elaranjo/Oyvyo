/* Real Electron preload/IPC/registry/Qwen and installed Laya ONNX across panel retirement.
 * Public golden data, synthetic shell; no holdout/installed-product/resource acceptance. */
const { app, BrowserWindow } = require('electron');
const http = require('node:http');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const output = path.resolve(process.env.OYVYO_LAYA_PANEL_REPORT_DIR || '.local/evidence/complete-agent-architecture/laya-panel-residency-native/native');
fs.mkdirSync(output, { recursive: true }); assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const binary = process.env.OYVYO_SIDECAR_PATH; assert.ok(binary && fs.existsSync(binary));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-panels-')); app.setPath('userData', root);
app.on('window-all-closed', () => {});
const { windowContextRegistry: registry } = require('../../dist/profiles/window_context_registry');
const { registerIpcHandlers } = require('../../dist/main/ipc');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { EmbeddedModels } = require('../../dist/ai/embedded_models');
const { RustLayaDecisionClient } = require('../../dist/ai/rust_laya_client');
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), acceptance: 'not-attested',
  scriptSha256: hash(__filename), candidateSha256: hash(binary), actualElectronPreloadIpcRegistryModelManagerAndQwen: true, actualLayaOnnx: true, layaResidencyChecks: [], outboundProxyRequests: 0, modelDownloads: 0,
  syntheticShellAndExtensionWiring: true, actualFullMainOrRenderedProductUi: false, noQualityOrResourceBaselineClaim: true,
  compiledSha256: Object.fromEntries(['dist/profiles/window_context_registry.js','dist/main/agent_panel_residency.js','dist/main/ipc.js','dist/main/chat.js','dist/ai/embedded_models.js','dist/preload.js','dist/core/rust_sidecar_client.js','dist/ai/rust_laya_client.js'].map(p => [p, hash(p)])),
  criteria: ['closing one of normal/private windows preserves the other and actual Qwen without reload', 'unregistered or malformed IPC cannot close another panel', 'main frame navigation retires its owner', 'real renderer crash retires only its owner', 'physical last window destruction closes aggregate residence'] };
fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
const save = () => fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
let client, embedded, laya, proxy, nativePid; const windows = [], operations = [], panelStates = [], layaPanelNotifications = [];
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

const layaDir = process.env.OYVYO_LAYA_MODEL_DIR, onnxRuntime = process.env.OYVYO_ONNXRUNTIME;
assert(layaDir && onnxRuntime && process.env.OYVYO_MODELS_DIR && process.env.OYVYO_LLAMA_SERVER);
const pinned = [
 ['laya.onnx',3807291,'a874eb254b58b0fcb1e7ad56fbb188c29d64e08c9a46b689433e1f52c66dba1e'],
 ['laya.onnx.data',1685258240,'487746363a8da57bcadb4345352997d22a0fb90d70aa22c6856668d023242aba'],
 ['laya_config.json',369,'5049005dc6ae3ca5e82cc7d85c421357d5c543817300c8e8c5281ddbc69bb561'],
 ['tokenizer/tokenizer.json',3583228,'6c8aaa9a542084f2457eab775d4eeb51f92a70c0fd9de28d5edb0ddec3c08d30'],
 ['tokenizer/tokenizer_config.json',308,'50044de60daaa73df97d262e15a40d4faf0160e7d742df64b377877a1320dd12']
];
async function fileHash(file) { const digest=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(file))digest.update(chunk);return digest.digest('hex'); }
async function verifyInstalled() {
 const verified={};for(const [relative,bytes,sha256] of pinned){const file=path.join(layaDir,relative);assert.equal(fs.statSync(file).size,bytes);assert.equal(await fileHash(file),sha256);verified[relative]={bytes,sha256};}
 const manifest=JSON.parse(fs.readFileSync('build-resources/onnxruntime/oyvyo-runtime-manifest.json'));assert.equal(hash(onnxRuntime),manifest.binarySha256);return {artifacts:verified,onnxruntimeSha256:manifest.binarySha256};
}
async function layaReady(stage) {
 assert.equal(client.child.pid,nativePid);assert.equal(client.child.exitCode,null);
 const status=await client.getLayaStatus();assert.equal(status.state,'ready');
 const decision=await laya.decide({gate:'laya-residency-known-golden',instructionLanguage:'en',state:{stage:'pre-execution',actionType:'click',targetName:'Continue',targetRole:'button'},questions:{status:{type:'choice',instructions:'Is the target element ready and unblocked for immediate interaction?',options:{ready:'Target element exists, is visible, and ready for action.',blocked:'Target element is obscured, disabled, loading, or not ready.'}},obstacle:{type:'choice',instructions:'Determine if there is a blocking overlay, cookie consent modal, or CAPTCHA.',options:{cookie:'Cookie consent, GDPR banner, or privacy terms popup blocking the page.',login:'Login or authentication modal blocking full view.',captcha:'CAPTCHA or bot verification prompt detected.',none:'No blocking overlays; page is clear for normal interaction.'}}}});
 assert.equal(decision.answers.status.choice,'ready');assert.equal(decision.answers.obstacle.choice,'none');
 report.layaResidencyChecks.push({stage,nativePid,state:status.state,actualOnnxDecision:true,statusChoice:decision.answers.status.choice,obstacleChoice:decision.answers.obstacle.choice,latencyMs:decision.latencyMs,knownGoldenNotHoldout:true});
}

(async () => {
  let exit = 0;
  try {
    report.installedBefore=await verifyInstalled();report.llamaRuntimeSha256=hash(process.env.OYVYO_LLAMA_SERVER);report.onnxRuntimeManifestSha256=hash('build-resources/onnxruntime/oyvyo-runtime-manifest.json');
    proxy=http.createServer((_req,res)=>{report.outboundProxyRequests++;res.writeHead(403);res.end();});proxy.on('connect',(_req,socket)=>{report.outboundProxyRequests++;socket.destroy();});await new Promise(resolve=>proxy.listen(0,'127.0.0.1',resolve));
    const proxyUrl='http://127.0.0.1:'+proxy.address().port;
    await app.whenReady();
    client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: root, HTTP_PROXY:proxyUrl, HTTPS_PROXY:proxyUrl, ALL_PROXY:proxyUrl, NO_PROXY:'127.0.0.1,localhost' } });
    const request = client.request.bind(client); client.request = (...args) => { operations.push(args[0]); return request(...args); };
    assert.equal((await client.start()).state, 'ready'); nativePid=client.child.pid;
    laya=new RustLayaDecisionClient(()=>client);const preparation=await laya.prepare();assert.equal(preparation.success,true,preparation.error);await layaReady('ready-before-any-panel');
    embedded = new EmbeddedModels({ getSidecar: () => client });
    const setChatOpen = embedded.setChatOpen.bind(embedded);
    embedded.setChatOpen = open => { panelStates.push(open); setChatOpen(open); };
    const extensions = { embeddedModels: embedded, layaDecisionClient: { setChatOpen: open => { layaPanelNotifications.push(open);laya.setChatOpen(open); } } };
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
    report.normalClosePreservedPrivatePanelAndActualQwenWithoutReload = true;await layaReady('normal-closed-private-panel-remains');
    assert.deepEqual(await invoke(foreign, false), { success: false, error: 'UNAUTHORIZED_SENDER' });
    assert.deepEqual(await invoke(b, 'false'), { success: false, error: 'INVALID_ARGUMENT' });
    assert.equal(embedded.isChatActive(), true); assert.deepEqual(panelStates, [true]); report.invalidCallersDidNotCloseOtherPanel = true;
    await b.loadURL('data:text/html,<title>Public next shell</title>Next shell');
    assert.equal(embedded.isChatActive(), false); report.navigationRetiredOnlyRemainingOwner = true;
    assert.deepEqual(await invoke(b, true), { success: true, state: 'warming' });
    assert.deepEqual(await invoke(a, true), { success: true, state: 'warming' });
    const crashed = once(b.webContents, 'render-process-gone'); b.webContents.forcefullyCrashRenderer(); await crashed;
    assert.equal(embedded.isChatActive(), true); report.rendererCrashPreservedOtherPanel = true;
    a.destroy(); assert.equal(embedded.isChatActive(), false); report.lastPhysicalOwnerDestroyed = true;await layaReady('renderer-crash-and-last-panel-owner-destroyed');
    assert.deepEqual(panelStates, [true, false, true, false]);
    // Notifications reach the real client; repeated native inference proves continued availability.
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
    await embedded.unload(true);await laya.unload(true);await layaReady('registry-retirement-and-forced-embedded-and-laya-api-unload');
    report.installedAfter=await verifyInstalled();assert.deepEqual(report.installedAfter,report.installedBefore);assert.equal(report.outboundProxyRequests,0);report.modelDownloadRequests=operations.filter(type=>type==='model_download').length;assert.equal(report.modelDownloadRequests,0);await client.stop(5000);assert.equal(client.child,null);report.sidecarStopped=true;
    report.panelStates = panelStates; report.operations = operations;
    report.completed = true; report.passed = true; save(); console.log(JSON.stringify(report));
  } catch (error) { exit = 1; report.passed = false; report.error = String(error.stack || error); save(); console.error(error.message); }
  finally {
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
    await embedded?.unload(true).catch(() => {}); await client?.stop(5000).catch(() => {});
    if(proxy)await new Promise(resolve=>proxy.close(resolve));report.closedNativeWindows=windows.every(window=>window.isDestroyed());fs.rmSync(root, { recursive: true, force: true });report.temporaryDataRemoved=!fs.existsSync(root);save();app.exit(exit);
  }
})();
