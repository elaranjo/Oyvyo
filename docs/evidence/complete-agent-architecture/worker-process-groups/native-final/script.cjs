/* Actual Qwen/ShowUI workers, forced worker exit/reload and cancellation. Public
 * synthetic prompts/image only. No browser delivery or quality acceptance. */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { EmbeddedModels } = require('../../dist/ai/embedded_models');
const binary = process.env.OYVYO_SIDECAR_PATH;
const output = path.resolve(process.env.OYVYO_WORKER_EXIT_REPORT_DIR || 'docs/evidence/complete-agent-architecture/worker-process-groups/native');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
assert.ok(binary && fs.existsSync(binary));
assert.ok(['darwin', 'linux'].includes(process.platform), 'This process-identity probe requires native ps; it does not attest Windows');
fs.mkdirSync(output, { recursive: true }); assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-local-model-cancel-'));
const image = fs.readFileSync(path.resolve('crates/oyvyo-agent-sidecar/tests/fixtures/showui-red-action-button.png'));
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), scriptSha256: hash(fs.readFileSync(__filename)), candidateSha256: hash(fs.readFileSync(binary)), sdkSha256: hash(fs.readFileSync('dist/core/rust_sidecar_client.js')), embeddedSha256: hash(fs.readFileSync('dist/ai/embedded_models.js')), platform: process.platform, arch: process.arch,
  actualSdkNativeWorkers: true, actualBrowserOrChatUi: false, syntheticPublicPromptsAndImage: true, imageSha256: hash(image), noProvider: true, acceptance: 'not-attested', cancellationBoundMs: 5000, reuseBoundMs: 20000, deadlineIsNotPerformanceBaseline: true, stages: [], emergencyWorkerCleanup: 0 };
fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
const save = () => fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
const longSchema = { type: 'object', properties: { items: { type: 'array', items: { type: 'integer', enum: [1] }, minItems: 128, maxItems: 128 } }, required: ['items'], additionalProperties: false };
const client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
let native, startedWaiter, embedded, stderrTail = '';
const workers = new Map();
const operations = [];
const request = client.request.bind(client);
client.request = (...args) => { operations.push(args[0]); return request(...args); };
function snapshotWorkers() {
  if (!native?.pid || native.exitCode !== null) return;
  for (const line of execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/);
    if (match && Number(match[2]) === native.pid && path.basename(match[3]) === 'llama-server') {
      const pid = Number(match[1]); workers.set(pid, { pid, command: match[3], birth: execFileSync('ps', ['-p', String(pid), '-o', 'lstart='], { encoding: 'utf8' }).trim() });
    }
  }
}
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
async function bound(promise, ms, label) {
  let timer; try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} exceeded bound`)), ms); })]); } finally { clearTimeout(timer); }
}
function nextProcessing() {
  return new Promise(resolve => { startedWaiter = resolve; });
}
const longChat = signal => client.chatWithModel([{ role: 'user', content: 'Public synthetic cancellation fixture. Return an object with exactly 128 integer items equal to 1.' }], { format: 'json', schema: longSchema, max_tokens: 4096, temperature: 0, ...(signal ? { signal } : {}) });
(async () => {
  try {
    assert.equal((await client.start()).state, 'ready'); assert.ok(client.status.capabilities.includes('models.request-cancellation.v1'));
    native = client.child; assert.ok(native?.pid);
    native.stderr.on('data', bytes => {
      stderrTail = (stderrTail + bytes.toString('utf8')).slice(-6000);
      if (startedWaiter && /slot[^\n]*processing task/.test(stderrTail)) { const notify = startedWaiter; startedWaiter = null; stderrTail = ''; notify(); }
    });
    await client.startTask('unrelated', 'Inspect public facts', false, 'public-profile', 'public-tab', 'direct_local_action', 6, []);
    for (const model of ['qwen2.5-0.5b', 'showui-2b']) {
      await client.loadModel(model); snapshotWorkers(); stderrTail = '';
      const row = { model }; report.stages.push(row); const opStart = operations.length;
      const abort = new AbortController(); const processing = nextProcessing().then(() => { row.actualWorkerProcessingObservedBeforeAbort = true; });
      let terminal = false;
      const pending = (model === 'qwen2.5-0.5b' ? longChat(abort.signal) : client.analyzeWithVision(image.toString('base64'), 'Find the center of the red action button', 'grounding', { signal: abort.signal }))
        .then(value => { terminal = true; row.unexpectedOutput = true; return { value }; }, error => { terminal = true; row.terminalError = { name: error.name, message: String(error.message).slice(0, 800) }; return { error: error.name }; });
      await bound(Promise.race([processing, pending.then(() => { if (!row.actualWorkerProcessingObservedBeforeAbort) throw new Error(`Inference ended before observed processing: ${JSON.stringify(row.terminalError ?? { unexpectedOutput: true })}`); })]), 10000, 'Worker processing observation'); assert.equal(terminal, false, 'Inference must still be in flight when abort is sent'); row.actualWorkerProcessingObservedBeforeAbort = true;
      const at = Date.now(); abort.abort(); const result = await bound(pending, report.cancellationBoundMs, 'Local cancellation');
      assert.deepEqual(result, { error: 'AbortError' }); row.abortMs = Date.now() - at; row.noModelOutputAccepted = true;
      assert.equal(client.status.state, 'ready'); assert.equal(client.child, native); row.sameNativeConnection = true;
      const reused = model === 'qwen2.5-0.5b'
        ? await bound(client.chatWithModel([{ role: 'user', content: 'Return exactly {"ready":true}.' }], { format: 'json', schema: { type: 'object', properties: { ready: { type: 'boolean', const: true } }, required: ['ready'], additionalProperties: false }, max_tokens: 32, temperature: 0 }), report.reuseBoundMs, 'Reuse Qwen')
        : await bound(client.analyzeWithVision(image.toString('base64'), 'Find the center of the red action button', 'grounding'), report.reuseBoundMs, 'Reuse ShowUI');
      assert.ok(reused.trim()); if (model === 'qwen2.5-0.5b') assert.equal(JSON.parse(reused).ready, true);
      row.workerReusedWithoutReload = !operations.slice(opStart).includes('model_load'); assert.equal(row.workerReusedWithoutReload, true);
      assert.equal((await client.getTaskState('unrelated')).status, 'Planning'); row.unrelatedTaskPreserved = true;
      snapshotWorkers();
      const live = [...workers.values()].filter(worker => alive(worker.pid));
      assert.equal(live.length, 1, 'Only the probe-owned current model worker may be faulted');
      const owned = live[0];
      const identity = execFileSync('ps', ['-p', String(owned.pid), '-o', 'ppid=', '-o', 'pgid=', '-o', 'comm='], { encoding: 'utf8' }).trim().split(/\s+/);
      assert.equal(Number(identity[0]), native.pid); assert.equal(Number(identity[1]), owned.pid); assert.equal(identity.slice(2).join(' '), owned.command);
      assert.equal(execFileSync('ps', ['-p', String(owned.pid), '-o', 'lstart='], { encoding: 'utf8' }).trim(), owned.birth);
      process.kill(owned.pid, 'SIGKILL');
      const deadBy = Date.now() + 2000;
      for (;;) {
        let state = '';
        try { state = execFileSync('ps', ['-p', String(owned.pid), '-o', 'stat='], { encoding: 'utf8' }).trim(); } catch {}
        if (!state || state.startsWith('Z')) break;
        assert.ok(Date.now() < deadBy, 'Faulted worker must stop running');
        await new Promise(resolve => setTimeout(resolve, 10));
      }
      const invoke = () => model === 'qwen2.5-0.5b'
        ? client.chatWithModel([{ role: 'user', content: 'Public worker exit fixture.' }], { max_tokens: 8 })
        : client.analyzeWithVision(image.toString('base64'), 'Find the red button', 'grounding');
      await assert.rejects(invoke(), /local model worker exited/);
      assert.equal(client.status.state, 'ready'); assert.equal(client.child, native);
      assert.equal((await client.getTaskState('unrelated')).status, 'Planning');
      await client.loadModel(model); snapshotWorkers();
      const reloaded = await bound(invoke(), report.reuseBoundMs, 'Explicit reload after worker death');
      assert.ok(reloaded.trim());
      row.forcedWorkerExit = { dedicatedProcessGroup: true, onlyVerifiedOwnedPidFaulted: true, closedFailureNoModelOutput: true,
        nativeConnectionPreserved: true, unrelatedTaskPreserved: true, explicitReloadSucceeded: true };
      await client.unloadModel(model); save();
    }
    // Compose the real ModelClient queue and lifetime with the actual SDK/workers.
    embedded = new EmbeddedModels({ getSidecar: () => client });
    assert.equal(await embedded.ensureReady(), true); const taskLease = embedded.pinActiveTask(), concurrentLease = embedded.pinActiveTask(); snapshotWorkers(); stderrTail = '';
    const modelRow = {}; report.embedded = modelRow; const beforeQueue = operations.length;
    const processingClient = nextProcessing();
    const abortActive = new AbortController(), abortQueued = new AbortController();
    const input = { messages: [{ role: 'user', content: 'Public cancellation fixture: return exactly128 integer items equal to1.' }], format: 'json', schema: longSchema, options: { max_tokens: 4096, temperature: 0 } };
    const active = embedded.chat({ ...input, signal: abortActive.signal }).then(() => ({ output: true }), error => ({ error: error.name }));
    const canceledQueued = embedded.chat({ messages: [{ role: 'user', content: 'This queued public request must never dispatch.' }], signal: abortQueued.signal })
      .then(() => ({ output: true }), error => ({ error: error.name }));
    abortQueued.abort(); assert.deepEqual(await bound(canceledQueued, 1000, 'Queued client abort'), { error: 'AbortError' });
    const reusedClient = embedded.chat({ messages: [{ role: 'user', content: 'Return exactly {"ready":true}.' }], format: 'json', schema: { type: 'object', properties: { ready: { type: 'boolean', const: true } }, required: ['ready'], additionalProperties: false }, options: { max_tokens: 32, temperature: 0 } });
    await bound(processingClient, 10000, 'Client inference processing');
    const beforeRelease = operations.length; embedded.unpinActiveTask(taskLease); embedded.unpinActiveTask(taskLease);
    await embedded.unload();
    assert.equal(operations.slice(beforeRelease).includes('model_unload'), false);
    modelRow.concurrentLeasePreservedDuringActualInference = true;
    assert.equal(operations.slice(beforeQueue).filter(op => op === 'model_chat').length, 1);
    abortActive.abort(); assert.deepEqual(await bound(active, report.cancellationBoundMs, 'Client active abort'), { error: 'AbortError' });
    assert.equal(JSON.parse((await bound(reusedClient, report.reuseBoundMs, 'Client queue continuation')).response).ready, true);
    assert.equal(operations.slice(beforeQueue).filter(op => op === 'model_chat').length, 2);
    Object.assign(modelRow, { actualQwenQueuedAndActiveCancellation: true, canceledQueuedRequestNeverDispatched: true, subsequentQueuedRequestSucceeded: true });
    stderrTail = ''; const visualProcessing = nextProcessing(); const beforeVision = operations.length;
    const visualCall = embedded.analyzeImage(image.toString('base64'), 'Find the center of the red action button', 'showui-2b:grounding')
      .then(() => ({ output: true }), error => ({ error: error.name }));
    await bound(visualProcessing, 20000, 'Client ShowUI processing'); snapshotWorkers();
    assert.ok(operations.slice(beforeVision).includes('vision_analyze'), 'Actual visual RPC must dispatch before forced release');
    await bound(embedded.unload(true), report.cancellationBoundMs, 'Forced client unload');
    assert.deepEqual(await bound(visualCall, 1000, 'Visual client settlement'), { error: 'AbortError' });
    assert.equal(embedded.isReady, false); assert.deepEqual([...workers.keys()].filter(alive), []);
    Object.assign(modelRow, { actualShowUiCanceledByForcedUnload: true, readinessDisabled: true, allOwnedWorkersExitedBeforeClientCleanup: true });
    embedded.unpinActiveTask(concurrentLease); await embedded.unload(true); embedded = null;
    assert.equal((await client.getTaskState('unrelated')).status, 'Planning'); modelRow.unrelatedTaskPreserved = true; save();
    // No caller abort: shutdown itself must reach the active local inference.
    await client.loadModel('qwen2.5-0.5b'); snapshotWorkers(); stderrTail = '';
    const processing = nextProcessing(); let terminal = false;
    const pending = longChat().then(() => { terminal = true; return 'output'; }, () => { terminal = true; return 'rejected'; });
    await bound(processing, 10000, 'Shutdown inference observation'); assert.equal(terminal, false);
    const at = Date.now(); await client.stop(5000);
    assert.equal(await bound(pending, 1000, 'Shutdown model settlement'), 'rejected');
    assert.equal(native.killed, false); assert.equal(native.exitCode, 0);
    const stillAlive = [...workers.keys()].filter(alive); assert.deepEqual(stillAlive, []);
    report.shutdown = { processingObservedBeforeShutdown: true, noCallerAbort: true, graceful: true, elapsedMs: Date.now() - at, modelOutputRejected: true, ownedWorkersExited: true, sidecarExitCode: native.exitCode };
    report.completed = true; report.passed = true; report.operations = operations; save(); console.log(JSON.stringify(report));
  } catch (error) { report.passed = false; report.error = String(error.stack || error); save(); throw error; }
  finally {
    startedWaiter = null; snapshotWorkers(); await embedded?.unload(true).catch(() => {}); await client.stop(2000).catch(() => {});
    // Clean up only exact children created by this probe if graceful teardown
    // failed. Such cleanup is reported and can never turn a failure into pass.
    for (const worker of workers.values()) if (alive(worker.pid)) {
      try {
        const birth = execFileSync('ps', ['-p', String(worker.pid), '-o', 'lstart='], { encoding: 'utf8' }).trim();
        const command = execFileSync('ps', ['-p', String(worker.pid), '-o', 'comm='], { encoding: 'utf8' }).trim();
        if (birth === worker.birth && command === worker.command) { process.kill(worker.pid, 'SIGKILL'); report.emergencyWorkerCleanup++; report.passed = false; }
      } catch {}
    }
    save(); fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
