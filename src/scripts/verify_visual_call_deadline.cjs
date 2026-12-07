/* Real SDK/native/Ollama HTTP adapter, loopback fixture answers. No real
 * multimodal model, browser frame, cloud call or semantic acceptance claim. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http'), assert = require('node:assert/strict'), crypto = require('node:crypto'), zlib = require('node:zlib');
const { performance } = require('node:perf_hooks');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = path.resolve(process.env.OYVYO_SIDECAR_PATH || 'target/release/oyvyo-agent');
const output = path.resolve(process.env.OYVYO_VISUAL_DEADLINE_REPORT_DIR || '.local/evidence/complete-agent-architecture/visual-call-deadline/native-final');
fs.mkdirSync(output, { recursive: true }); assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const frame = fs.readFileSync('crates/oyvyo-agent-sidecar/tests/fixtures/showui-red-action-button.png').toString('base64');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-visual-deadline-'));
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), scriptSha256: hash(__filename), candidateSha256: hash(binary), sdkSha256: hash('dist/core/rust_sidecar_client.js'), acceptance: 'not-attested', transport: 'real native Ollama adapter to loopback fixture', realMultimodalModel: false, browserUi: false, trials: [] };
fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
let mode = 'slow-probe', incoming, receivedResolve;
const requests = [], sockets = new Set(), timers = new Set();
function colors(encoded) {
  const png = Buffer.from(encoded, 'base64'); assert.equal(png.readUInt32BE(16), 96); assert.equal(png.readUInt32BE(20), 64); assert.equal(png[25], 2);
  const chunks = []; for (let offset = 8; offset < png.length;) { const size = png.readUInt32BE(offset), type = png.subarray(offset + 4, offset + 8).toString(); if (type === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + size)); offset += size + 12; }
  const pixels = zlib.inflateSync(Buffer.concat(chunks)); assert.equal(pixels[30 * 289], 0);
  return [12, 36, 60, 84].map(x => { const p = 30 * 289 + 1 + x * 3; return pixels[p] > 200 ? 'red' : pixels[p + 1] > 100 ? 'green' : 'blue'; });
}
const server = http.createServer(async (request, response) => {
  const chunks = []; for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks)); const current = body.messages.at(-1), probe = current.content.includes('This is a synthetic capability test');
  const row = { mode, probe, receivedAt: performance.now(), callerFrame: current.images?.includes(frame) === true }; requests.push(row); receivedResolve?.();
  response.on('close', () => { row.closed = true; });
  const send = () => {
    let answer = { effect: 'uncertain', impact: 'uncertain', evidence: ['visual_after'], uncertainty: 'Fixture transport only.' };
    if (probe) { const before = colors(current.images[0]), after = colors(current.images[1]); const nonce = current.content.match(/Echo nonce '([a-f0-9]{64})'/)?.[1]; assert.ok(nonce); answer = { before_left: before[0], after_left: after[0], after_blue_count: after.filter(color => color === 'blue').length, changed: JSON.stringify(before) !== JSON.stringify(after), nonce }; }
    response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify(answer) }, done: true }));
  };
  const delay = mode === 'slow-probe' || mode === 'slow-frame' && !probe || mode === 'caller-abort' ? 5000 : probe ? 120 : 0;
  if (delay) { const timer = setTimeout(() => { timers.delete(timer); if (!response.destroyed) send(); }, delay); timers.add(timer); } else send();
});
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
const client = new RustSidecarClient({ executablePath: binary, env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
const scope = { taskId: 'fixture', profileId: 'profile', tabId: 'tab', objectiveRevision: 1, actionId: 'action', generation: 1 };
const exposure = { profileId: 'profile', revision: 'grant', allowRemoteScreenshots: true };
const rpc = [], request = client.request.bind(client); client.request = (...args) => { rpc.push(args[0]); return request(...args); };
const settleHttp = async () => { const end = performance.now() + 2000; while (requests.some(row => !row.closed) && performance.now() < end) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(requests.every(row => row.closed), 'HTTP attempts must close after native drain'); };
(async () => {
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); assert.equal((await client.start()).state, 'ready'); const native = client.child;
    const endpoint = `http://127.0.0.1:${server.address().port}`;
    const call = (model, timeoutMs, signal) => client.assessWithProviderVision('ollama', model, scope, 'Public deadline frame transport fixture.', frame, { endpoint, timeoutMs, signal, imageExposure: exposure });
    for (const phase of ['slow-probe', 'slow-frame']) {
      mode = phase; const startIndex = requests.length, startRpc = rpc.length, at = performance.now(), budget = phase === 'slow-probe' ? 1000 : 2000;
      const error = await call(phase, budget).then(() => null, error => error);
      assert.ok(error && /deadline|timed out/i.test(error.message), String(error));
      const elapsed = performance.now() - at; assert.ok(elapsed < budget + 2000, 'Deadline plus bounded IPC settlement harness margin');
      assert.equal((await client.request('ping')).type, 'pong'); await settleHttp();
      const rows = requests.slice(startIndex), types = rpc.slice(startRpc);
      if (phase === 'slow-probe') { assert.ok(rows.length >= 1 && rows.length <= 2); assert.ok(rows.every(row => row.probe && !row.callerFrame)); assert.ok(!types.includes('provider_vision_assessment')); }
      else { assert.equal(rows.filter(row => row.probe).length, 3); assert.ok(rows.filter(row => row.callerFrame).length >= 1 && rows.filter(row => row.callerFrame).length <= 2); }
      report.trials.push({ phase, budgetMs: budget, elapsedMs: elapsed, errorName: error.name, callerFrames: rows.filter(row => row.callerFrame).length, syntheticProbeRequests: rows.filter(row => row.probe).length, httpAttemptsClosed: true, nativePingAfterDrain: true, requestTypes: types });
    }
    mode = 'success'; assert.equal(JSON.parse(await call('slow-frame', 2000)).effect, 'uncertain');
    report.successAfterDeadline = true;
    mode = 'caller-abort'; const controller = new AbortController(); incoming = new Promise(resolve => { receivedResolve = resolve; });
    const pending = call('slow-frame', 2000, controller.signal).then(() => null, error => error); await Promise.race([incoming, pending.then(error => { throw error || new Error('Call ended before fixture frame receipt'); })]); receivedResolve = undefined;
    controller.abort(new Error('PRIVATE_ABORT_REASON')); const error = await pending; assert.equal(error.name, 'AbortError'); assert.equal(error.message, 'Model request cancelled');
    await client.request('ping'); await settleHttp(); report.callerAbort = { closedMetadata: true, httpClosedAfterDrain: true, nativePingPreserved: true };
    await client.stop(5000); assert.equal(native.exitCode, 0); assert.equal(native.killed, false); report.gracefulExit0 = true; report.passed = true;
  } catch (error) { report.passed = false; report.error = String(error.stack || error); process.exitCode = 1; }
  finally {
    await client.stop(5000); for (const timer of timers) clearTimeout(timer); for (const socket of sockets) socket.destroy(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n'); fs.rmSync(root, { recursive: true, force: true });
    console.log(JSON.stringify({ passed: report.passed, trials: report.trials.length, transport: report.transport }));
  }
})();
