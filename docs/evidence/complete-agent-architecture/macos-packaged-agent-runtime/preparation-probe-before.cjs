/* Read-only reply barriers are explicit harness instrumentation. Native SDK,
 * artifact status and ShowUI load/unload are real; no browser/quality claim. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { EmbeddedModels } = require('../../dist/ai/embedded_models');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const output = path.resolve(process.env.OYVYO_PREPARATION_REPORT_DIR || 'docs/evidence/complete-agent-architecture/local-model-preparation');
fs.mkdirSync(output, { recursive: true });
assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const binary = process.env.OYVYO_SIDECAR_PATH;
assert.ok(binary && fs.existsSync(binary));
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), acceptance: 'not-attested',
  scriptSha256: hash(__filename), candidateSha256: hash(binary), sdkSha256: hash('dist/core/rust_sidecar_client.js'),
  embeddedSha256: hash('dist/ai/embedded_models.js'), abortHelperSha256: hash('dist/ai/model_abort.js'),
  platform: process.platform, arch: process.arch, realNativeStatusAndLoad: true, instrumentedReplyBarriers: true,
  criteria: ['cancel metadata before reply; no later load/image', 'close/reopen warmup; old reply cannot reload or clear fresh owner', 'dispatched load waits for settlement; no image after abort', 'unrelated task remains Planning'],
  noBrowserUiOrSemanticQualityClaim: true, nativeLoadNotPreempted: true };
fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
const save = () => fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function bound(pending, label, ms = 20000) {
  let timer;
  try { return await Promise.race([pending, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} exceeded harness bound`)), ms); })]); }
  finally { clearTimeout(timer); }
}
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-model-preparation-'));
const client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
const model = new EmbeddedModels({ getSidecar: () => client });
const operations = [];
const request = client.request.bind(client);
client.request = (...args) => { operations.push(args[0]); return request(...args); };
const status = client.getModelDownloadStatus.bind(client), load = client.loadModel.bind(client);
let statusBarriers = [], loadBarrier, loadObserved, taskLease;
const barriers = [];
client.getModelDownloadStatus = async (...args) => {
  const result = await status(...args);
  if (args[0] === 'showui-2b' && result.status === 'installed' && statusBarriers.length) {
    const barrier = statusBarriers.shift(); assert.equal(result.status, 'installed');
    barrier.observed.resolve(); await barrier.release.promise;
  }
  return result;
};
client.loadModel = async (...args) => {
  await load(...args);
  loadObserved?.resolve();
  if (loadBarrier) { const barrier = loadBarrier; loadBarrier = undefined; await barrier.promise; }
};
const holdStatus = () => { const item = { observed: deferred(), release: deferred() }; statusBarriers.push(item); barriers.push(item.release); return item; };
const noOutput = pending => pending.then(() => 'unexpected-output', error => error.name);
const image = fs.readFileSync('crates/oyvyo-agent-sidecar/tests/fixtures/showui-red-action-button.png').toString('base64');
(async () => {
  try {
    assert.equal((await client.start()).state, 'ready');
    await client.startTask('unrelated', 'Inspect public facts', false, 'public-profile', 'public-tab', 'direct_local_action', 6, []);
    taskLease = model.pinActiveTask();
    const before = operations.length, held = holdStatus(), abort = new AbortController();
    const pending = noOutput(model.analyzeImage(image, 'Public synthetic target', undefined, { signal: abort.signal }));
    await bound(Promise.race([held.observed.promise, pending.then(result => { throw new Error(`Preparation ended before installed-status barrier: ${result}`); })]), 'Real installed artifact status', 120000); abort.abort();
    assert.equal(await bound(pending, 'Cancelled metadata settlement', 1000), 'AbortError');
    assert.equal(operations.slice(before).includes('model_load'), false);
    held.release.resolve(); await new Promise(resolve => setImmediate(resolve));
    assert.equal(operations.slice(before).includes('model_load'), false);
    assert.equal(operations.slice(before).includes('vision_analyze'), false);
    assert.equal(model.getModelStatus('showui-2b'), 'missing');
    report.cancelledMetadata = { settledBeforeHeldReply: true, noLoadOrImageAfterLateReply: true, noStaleStatusPromotion: true };
    model.unpinActiveTask(taskLease); await client.unloadModel('showui-2b');

    assert.equal(await model.getVerifiedModelStatus('showui-2b'), 'installed');
    const old = holdStatus(), fresh = holdStatus();
    const warmStart = operations.length;
    model.setChatOpen(true); await bound(old.observed.promise, 'Old warm metadata');
    model.setChatOpen(false); model.setChatOpen(true); await bound(fresh.observed.promise, 'Fresh warm metadata');
    old.release.resolve(); await new Promise(resolve => setImmediate(resolve));
    const beforeRepeat = operations.length; model.setChatOpen(true); await new Promise(resolve => setImmediate(resolve));
    assert.equal(operations.slice(beforeRepeat).includes('model_get_download_status'), false);
    assert.equal(operations.slice(warmStart).includes('model_load'), false);
    loadObserved = deferred(); fresh.release.resolve(); await bound(loadObserved.promise, 'Fresh native ShowUI load', 120000); loadObserved = undefined;
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(operations.slice(warmStart).filter(op => op === 'model_load').length, 1);
    model.setChatOpen(false); await client.unloadModel('showui-2b');
    report.panelReopen = { oldReplyDidNotLoad: true, oldFinalizerDidNotClearFreshPreparation: true, exactlyOneFreshNativeLoad: true };

    taskLease = model.pinActiveTask(); loadObserved = deferred(); loadBarrier = deferred(); barriers.push(loadBarrier);
    const dispatchedAbort = new AbortController(); let settled = false;
    const afterDispatch = noOutput(model.analyzeImage(image, 'Public synthetic target', undefined, { signal: dispatchedAbort.signal }));
    void afterDispatch.then(() => { settled = true; });
    await bound(loadObserved.promise, 'Real load before held acknowledgement', 120000);
    dispatchedAbort.abort(); await new Promise(resolve => setImmediate(resolve)); assert.equal(settled, false);
    barriers[barriers.length - 1].resolve();
    assert.equal(await bound(afterDispatch, 'Load settlement after abort', 1000), 'AbortError');
    assert.equal(operations.includes('vision_analyze'), false);
    model.unpinActiveTask(taskLease); await client.unloadModel('showui-2b');
    report.dispatchedLoad = { realNativeLoadCompletedBeforeHeldAck: true, waitedForAck: true, imageNeverTransported: true, noPreemptionClaim: true };
    assert.equal((await client.getTaskState('unrelated')).status, 'Planning');
    report.unrelatedTaskPreserved = true;
    await model.unload(true); await client.stop(5000);
    report.completed = true; report.passed = true; report.operations = operations; save(); console.log(JSON.stringify(report));
  } catch (error) { report.passed = false; report.error = String(error.stack || error); save(); throw error; }
  finally {
    for (const barrier of barriers) barrier.resolve();
    await model.unload(true).catch(() => {}); await client.stop(5000).catch(() => {});
    save(); fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
