/* Direct native protocol; real pinned Qwen/ShowUI, public synthetic input.
 * Bounds are harness deadlines, not calibrated performance or quality budgets. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const assert = require('node:assert/strict');
const binary = path.resolve(process.env.OYVYO_SIDECAR_PATH);
const output = path.resolve(process.env.OYVYO_CONTROL_REPORT_DIR);
const baseline = process.env.OYVYO_CONTROL_BASELINE === '1';
fs.mkdirSync(output, { recursive: true });
assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Fresh directory required');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), candidateSha256: hash(binary), scriptSha256: hash(__filename), baseline, acceptance: 'not-attested', platform: process.platform, arch: process.arch,
  frozen: { positiveRoundsPerOperation: 3, controlBoundMs: 5000, baselineObservationMs: 1000, settlementBoundMs: 30000, coldLoadModel: 'showui-2b', inferenceModel: 'qwen2.5-0.5b', noBrowserQualityOrPerformanceAcceptance: true }, trials: [], emergencyCleanup: 0 };
const save = name => fs.writeFileSync(path.join(output, name || 'results.json'), JSON.stringify(report, null, 2) + '\n');
save('frozen-before-run.json');
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function bound(pending, ms, label) {
  let timer;
  try { return await Promise.race([pending, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timeout`)), ms); })]); }
  finally { clearTimeout(timer); }
}
const envelope = (request_id, type, payload) => JSON.stringify({ protocol_version: 2, request_id, type, ...(payload ? { payload } : {}) }) + '\n';
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };
const children = pid => require('./native_model_processes.cjs').listModelWorkers(pid).map(worker => worker.pid);
async function trial(kind, round) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-responsive-controls-'));
  const child = spawn(binary, [], { env: { ...process.env, OYVYO_USER_DATA_DIR: root }, stdio: ['pipe', 'pipe', 'pipe'] });
  const row = { kind, round, workers: [] }; report.trials.push(row);
  const received = new Map(), waiters = new Map(); let partial = '', stderr = '', processing;
  const exited = new Promise(resolve => child.once('close', (code, signal) => resolve({ code, signal })));
  child.stdin.on('error', error => { row.stdinError = error.code; });
  child.stdout.on('data', bytes => {
    partial += bytes; let at;
    while ((at = partial.indexOf('\n')) >= 0) {
      const message = JSON.parse(partial.slice(0, at)); partial = partial.slice(at + 1);
      received.set(message.request_id, { message, at: Date.now() });
      waiters.get(message.request_id)?.(message); waiters.delete(message.request_id);
    }
  });
  child.stderr.on('data', bytes => {
    stderr = (stderr + bytes).slice(-8000);
    if (processing && /slot[^\n]*processing task/.test(stderr)) { processing(); processing = undefined; }
  });
  const wait = id => received.has(id) ? Promise.resolve(received.get(id).message) : new Promise(resolve => waiters.set(id, resolve));
  const request = (id, type, payload) => { const pending = wait(id); child.stdin.write(envelope(id, type, payload)); return bound(pending, 120000, type); };
  try {
    await request('hello', 'hello', { supported_versions: [2] });
    if (kind !== 'cold-load') assert.equal((await request('load', 'model_load', { model_id: 'qwen2.5-0.5b' })).response.type, 'model_loaded');
    const active = wait('active');
    if (kind === 'cold-load') {
      child.stdin.write(envelope('active', 'model_load', { model_id: 'showui-2b' }));
      await bound((async () => { while (!children(child.pid).length) { assert.equal(received.has('active'), false); await delay(40); } })(), 120000, 'real cold worker launch');
    } else {
      stderr = ''; const started = new Promise(resolve => { processing = resolve; });
      child.stdin.write(envelope('active', 'model_chat', { messages: [{ role: 'user', content: 'Public cancellation test. Return exactly 128 integer items equal to 1.' }], format: 'json', schema: { type: 'object', properties: { items: { type: 'array', items: { type: 'integer', enum: [1] }, minItems: 128, maxItems: 128 } }, required: ['items'], additionalProperties: false }, max_tokens: 4096, temperature: 0 }));
      await bound(started, 10000, 'real inference processing');
    }
    row.workers = children(child.pid); assert.equal(row.workers.length, 1);
    assert.equal(received.has('active'), false); row.actualOperationPendingBeforeControls = true;
    if (kind === 'broken-output') {
      child.stdout.destroy(); child.stdin.write(envelope('broken-ping', 'ping'));
      row.exit = await bound(exited, 30000, 'broken output shutdown');
      assert.equal(row.exit.code, 1); assert.equal(row.exit.signal, null);
    } else {
      const queued = wait('ordered');
      child.stdin.write(envelope('ordered', 'agent_get_state', { task_id: 'public-absent-task' }));
      const at = Date.now(); const ids = ['ping', 'status', 'route']; const responses = Promise.all(ids.map(wait));
      child.stdin.write(envelope('ping', 'ping') + envelope('status', 'get_status') + envelope('route', 'classify_instruction', { instruction: 'Olá', cloud_enabled: false }));
      if (baseline) {
        await delay(report.frozen.baselineObservationMs);
        assert.ok(ids.every(id => !received.has(id))); row.controlsBlockedBeforeCancel = true;
      } else {
        const controls = await bound(responses, report.frozen.controlBoundMs, 'pure controls');
        row.controlLatencyMs = Object.fromEntries(ids.map(id => [id, received.get(id).at - at]));
        assert.equal(received.has('active'), false); assert.equal(received.has('ordered'), false);
        assert.deepEqual(controls.map(m => m.response.type), ['pong', 'status', 'intent_classification']);
        for (const m of controls) { assert.deepEqual(m.events, []); assert.ok(!m.task_acknowledgement); assert.ok(!m.recovery_context); }
        assert.ok(controls[1].response.payload.capabilities.includes('ipc.pure-control-lane.v1'));
        row.pureControlsBeforeActiveAndOrderedReply = true;
      }
      const cancel = request('cancel', 'cancel', { target_request_id: 'active' });
      assert.equal((await bound(active, 30000, 'cancelled active operation')).response.type, 'model_failed');
      assert.equal((await cancel).response.type, 'cancel_accepted');
      assert.equal((await queued).response.type, 'agent_state_not_found');
      await bound(responses, 5000, 'control settlement');
      assert.equal((await request('shutdown', 'shutdown')).response.type, 'shutdown_accepted');
      row.exit = await bound(exited, 30000, 'native shutdown'); assert.deepEqual(row.exit, { code: 0, signal: null });
      row.cancelledWithoutOutput = ![...received.values()].some(v => v.message.response?.type === 'model_output'); assert.ok(row.cancelledWithoutOutput);
    }
    assert.ok(row.workers.every(pid => !alive(pid))); row.workersRetired = true; row.passed = true;
  } catch (error) {
    row.failure = String(error.stack || error);
    throw error;
  } finally {
    row.repliesAtCleanup = [...received.values()].map(v => ({ id: v.message.request_id, type: v.message.response?.type, code: v.message.error?.code }));
    row.lastStderr = stderr.replace(/oyvyo-[0-9a-f]+/g, '[ephemeral-key]'); save();
    if (child.exitCode === null && child.signalCode === null && !row.passed) {
      child.stdin.write(envelope('cleanup-cancel', 'cancel', { target_request_id: 'active' }) + envelope('cleanup-shutdown', 'shutdown'));
      try { await bound(exited, 10000, 'cooperative failed probe shutdown'); } catch { /* diagnosed below */ }
    }
    if (child.exitCode === null && child.signalCode === null) { report.emergencyCleanup++; child.kill('SIGTERM'); await bound(exited, 10000, 'emergency child exit'); }
    row.temporaryProfileRemoved = !row.workers.some(alive);
    if (row.temporaryProfileRemoved) fs.rmSync(root, { recursive: true, force: true });
    save();
  }
}
(async () => {
  try {
    if (baseline) await trial('inference', 1);
    else { for (let n = 1; n <= 3; n++) { await trial('cold-load', n); await trial('inference', n); } await trial('broken-output', 1); }
    assert.equal(report.emergencyCleanup, 0); report.passed = true; save(); console.log(JSON.stringify(report));
  } catch (error) { report.passed = false; report.error = String(error.stack || error); save(); console.error(error.message); process.exitCode = 1; }
})();
