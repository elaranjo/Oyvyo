/* Actual SDK and full native JSONL service in an opt-in Rust test executable.
 * Only fixed-provider credentials/HTTP routing are test fixtures. Libtest
 * headings are filtered; JSON protocol envelopes are forwarded unchanged.
 * No production endpoint/TLS override, real cloud/model or installed claim. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http'), assert = require('node:assert/strict'), crypto = require('node:crypto'), zlib = require('node:zlib');
const { performance } = require('node:perf_hooks');
const { spawn } = require('node:child_process');
const { Transform } = require('node:stream');
const provider = process.env.OYVYO_TEST_FIXED_PROVIDER; assert.ok(['anthropic', 'gemini'].includes(provider));
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = path.resolve(process.env.OYVYO_TEST_FIXED_BIN || 'target/debug/deps/oyvyo_agent-5ea98483b96f53b2');
const output = path.resolve(process.env.OYVYO_TEST_FIXED_REPORT_DIR || `.local/evidence/complete-agent-architecture/fixed-visual-native-rpc/sdk-${provider}`);
fs.mkdirSync(output, { recursive: true }); assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const frame = fs.readFileSync('crates/oyvyo-agent-sidecar/tests/fixtures/showui-red-action-button.png').toString('base64');
const beforeFrame = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const beforeFingerprint = crypto.createHash('sha256').update(Buffer.from(beforeFrame, 'base64')).digest('hex');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-visual-deadline-'));
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), scriptSha256: hash(__filename), testExecutableSha256: hash(binary), releaseExecutableRun: false, fixtureKey: 'compiled into test executable only', provider, sdkSha256: hash('dist/core/rust_sidecar_client.js'), acceptance: 'not-attested', transport: 'SDK/full native JSONL service in test executable; fixed-provider HTTP routing/key fixture', realMultimodalModel: false, browserUi: false, trials: [] };
fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
let mode = 'slow-probe', incoming, receivedResolve;
const requests = [], sockets = new Set(), timers = new Set();
function colors(encoded) {
  const png = Buffer.from(encoded, 'base64'); assert.equal(png.readUInt32BE(16), 96); assert.equal(png.readUInt32BE(20), 64); assert.equal(png[25], 2);
  const chunks = []; for (let offset = 8; offset < png.length;) { const size = png.readUInt32BE(offset), type = png.subarray(offset + 4, offset + 8).toString(); if (type === 'IDAT') chunks.push(png.subarray(offset + 8, offset + 8 + size)); offset += size + 12; }
  const pixels = zlib.inflateSync(Buffer.concat(chunks)); assert.equal(pixels[30 * 289], 0);
  return [12, 36, 60, 84].map(x => { const p = 30 * 289 + 1 + x * 3; return pixels[p] > 200 ? 'red' : pixels[p + 1] > 100 ? 'green' : 'blue'; });
}
const server = http.createServer((request, response) => { void handleRequest(request, response).catch(error => { report.fixtureError = String(error.message); response.destroy(); }); });
async function handleRequest(request, response) {
  const chunks = []; for await (const chunk of request) chunks.push(chunk);
  const body = JSON.parse(Buffer.concat(chunks));
  const parts = provider === 'anthropic' ? body.messages.at(-1).content : body.contents.at(-1).parts;
  const current = { content: parts.filter(part => typeof part.text === 'string').map(part => part.text).join('\n'), images: parts.flatMap(part => part.source?.data ? [part.source.data] : part.inlineData?.data ? [part.inlineData.data] : []) };
  assert.equal(request.headers[provider === 'anthropic' ? 'x-api-key' : 'x-goog-api-key'], 'OYVYO_FIXED_PROVIDER_WIRE_TEST_SECRET_v1');
  assert.ok(provider === 'anthropic' ? request.url === '/v1/messages' : request.url.startsWith('/v1beta/models/') && !request.url.includes('key='));
  const system = provider === 'anthropic' ? body.system : body.systemInstruction.parts.map(part => part.text).join('\n');
  assert.ok(system.includes('Browser authority policy:'));
  const probe = current.content.includes('This is a synthetic capability test');
  if (!probe) { assert.deepEqual(current.images, [beforeFrame, frame]); assert.ok(current.content.includes('objective=check public report; expectation=report visible; history=prior uncertain')); assert.ok(JSON.stringify(body).includes('uncertainty')); }
  const row = { mode, probe, receivedAt: performance.now(), callerFrame: current.images?.includes(frame) === true }; requests.push(row); receivedResolve?.();
  response.on('close', () => { row.closed = true; });
  if (mode === 'cold-auth' && probe) { response.statusCode = 401; response.end('{"error":"fixture authentication failure"}'); return; }
  const send = () => {
    let answer = { effect: 'uncertain', impact: 'uncertain', evidence: ['visual_after'], uncertainty: 'Fixture transport only.' };
    if (probe) { const before = colors(current.images[0]), after = colors(current.images[1]); const nonce = current.content.match(/Echo nonce '([a-f0-9]{64})'/)?.[1]; assert.ok(nonce); answer = { before_left: before[0], after_left: after[0], after_blue_count: after.filter(color => color === 'blue').length, changed: JSON.stringify(before) !== JSON.stringify(after), nonce }; }
    response.setHeader('content-type', 'application/json'); response.end(JSON.stringify(provider === 'anthropic' ? { content: [{ type: 'text', text: JSON.stringify(answer) }] } : { candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] }));
  };
  const delay = mode === 'slow-probe' || mode === 'slow-frame' && !probe || mode === 'caller-abort' ? 5000 : probe ? 120 : 0;
  if (delay) { const timer = setTimeout(() => { timers.delete(timer); if (!response.destroyed) send(); }, delay); timers.add(timer); } else send();
}
server.on('connection', socket => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
let harnessLines = 0;
const client = new RustSidecarClient({ executablePath: binary, args: ['fixed_visual_rpc_tests::fixed_provider_protocol_bridge', '--exact', '--ignored', '--nocapture', '--quiet'],
  env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: process.env.TMPDIR, SystemRoot: process.env.SystemRoot, OYVYO_USER_DATA_DIR: root },
  spawnProcess(file, args, options) {
    const child = spawn(file, args, { ...options, env: { ...options.env, OYVYO_TEST_FIXED_PROVIDER: provider, OYVYO_TEST_FIXED_ENDPOINT: `http://127.0.0.1:${server.address().port}`, OYVYO_ANTHROPIC_API_KEY: 'UNUSED_ENV_CREDENTIAL_CANARY', OYVYO_GEMINI_API_KEY: 'UNUSED_ENV_CREDENTIAL_CANARY' } });
    let buffered = '';
    const filtered = new Transform({ transform(chunk, encoding, done) {
      try {
        buffered += chunk.toString('utf8'); assert.ok(Buffer.byteLength(buffered) <= 8 * 1024 * 1024);
        let end;
        while ((end = buffered.indexOf('\n')) !== -1) {
          const line = buffered.slice(0, end); buffered = buffered.slice(end + 1);
          if (line.startsWith('{')) { const envelope = JSON.parse(line); assert.equal(envelope.protocol_version, 2); this.push(line + '\n'); }
          else if (line.trim()) harnessLines++;
        }
        done();
      } catch (error) { done(error); }
    } });
    filtered.on('error', () => child.kill()); child.stdout.pipe(filtered); child.stdout = filtered;
    const write = child.stdin.write.bind(child.stdin);
    child.stdin.write = (chunk, ...args) => {
      for (const line of String(chunk).trim().split('\n')) { const request = JSON.parse(line); assert.ok(['hello', 'ping', 'shutdown', 'cancel', 'agent_start', 'agent_observe', 'agent_get_state', 'agent_cancel', 'provider_model_capabilities', 'provider_vision_assessment'].includes(request.type)); }
      return write(chunk, ...args);
    };
    return child;
  },
});
const scope = { taskId: 'fixture', profileId: 'profile', tabId: 'tab', objectiveRevision: 1, actionId: 'action', generation: 2, beforeGeneration: 1, beforeFingerprint };
const exposure = { profileId: 'profile', revision: 'grant', allowRemoteScreenshots: true };
const rpc = [], request = client.request.bind(client); client.request = (...args) => { rpc.push(args[0]); return request(...args); };
const settleHttp = async () => { const end = performance.now() + 2000; while (requests.some(row => !row.closed) && performance.now() < end) await new Promise(resolve => setTimeout(resolve, 10)); assert.ok(requests.every(row => row.closed), 'HTTP attempts must close after native drain'); };
(async () => {
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); assert.equal((await client.start()).state, 'ready'); const native = client.child;
    await client.startTask('fixture', 'Check public report', false, 'profile', 'tab');
    await client.observeTask('fixture', { profileId: 'profile', tabId: 'tab', generation: 2, url: 'https://public.invalid', title: 'Public report', pageText: 'Public report status.', fields: [], nodes: [] });
    const schema = { type: 'object', properties: { effect: { type: 'string' }, impact: { type: 'string' }, evidence: { type: 'array', items: { type: 'string' } }, uncertainty: { type: 'string' } }, required: ['effect', 'impact', 'evidence', 'uncertainty'] };
    const call = (model, timeoutMs, signal) => client.assessWithProviderVision(provider, model, scope, 'objective=check public report; expectation=report visible; history=prior uncertain; generation=2; revision=1', frame, { timeoutMs, signal, imageExposure: exposure, beforeImageBase64: beforeFrame, schema });
    mode = 'cold-auth'; const coldIndex = requests.length;
    await assert.rejects(call('auth-model', 2000), /provider authentication failed/);
    assert.equal(requests.length - coldIndex, 1); assert.ok(requests.at(-1).probe && !requests.at(-1).callerFrame);
    assert.equal(client.getCachedModelCapabilities(provider, 'auth-model', 'profile', exposure), undefined);
    assert.equal(client.status.state, 'ready');
    report.coldAuthentication = { explicitFailure: true, oneProbeNoRetry: true, callerFrameAbsent: true, notCachedAsMissingCapacity: true, connectionPreserved: true };
    mode = 'success'; assert.equal(JSON.parse(await call('auth-model', 2000)).effect, 'uncertain');
    report.explicitRetryAfterFixtureAuthRecovery = true;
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
    const state = await client.getTaskState('fixture'); assert.equal(state.status, 'Planning'); assert.equal(state.step_count, 0); report.noTaskCompletionOrAction = true;
    await client.cancelTask('fixture', 'cancelled');
    await client.stop(5000); assert.equal(native.exitCode, 0); assert.equal(native.killed, false); assert.ok(!report.fixtureError, report.fixtureError); report.gracefulExit0 = true; report.filteredLibtestLines = harnessLines; report.protocolEnvelopesUnmodified = true; report.passed = true;
  } catch (error) { report.passed = false; report.error = String(error.stack || error); process.exitCode = 1; }
  finally {
    await client.stop(5000); for (const timer of timers) clearTimeout(timer); for (const socket of sockets) socket.destroy(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n'); fs.rmSync(root, { recursive: true, force: true });
    console.log(JSON.stringify({ passed: report.passed, trials: report.trials.length, transport: report.transport }));
  }
})();
