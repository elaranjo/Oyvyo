/* Local-only integration: synthetic provider, isolated SQLite, no browser. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');

const binary = process.env.OYVYO_SIDECAR_PATH;
const destination = process.env.OYVYO_WRITE_CANCEL_REPORT;
const legacy = process.env.OYVYO_EXPECT_LEGACY === '1';
assert.ok(binary && fs.existsSync(binary) && destination && !fs.existsSync(destination));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-profile-write-verification-'));
const metrics = [], queue = [];
const client = new RustSidecarClient({ executablePath: path.resolve(binary),
  env: { ...process.env, OYVYO_USER_DATA_DIR: root, OYVYO_BENCHMARK_NETWORK_METRICS: '1' },
  onRequestMetrics: event => metrics.push(event), onQueueMetrics: event => queue.push(event) });
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(predicate, label, timeoutMs = 10000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) { if (predicate()) return; await sleep(10); }
  throw new Error(`Timed out waiting for ${label}`);
}
let server, response, lock;
(async () => { try {
  assert.equal((await client.start()).state, 'ready');
  const supported = client.status.capabilities.includes('profile.storage-write-cancellation.v1');
  if (legacy) {
    assert.equal(supported, false);
    const before = metrics.length;
    await assert.rejects(client.writeProfileStore('profile-test', 'history', 1, { fixture: 1 }), /safe profile write cancellation/);
    assert.equal(metrics.length, before, 'No request should be dispatched for an unsupported write');
    assert.equal(await client.readProfileStore('profile-test', 'history'), null);
    fs.writeFileSync(destination, JSON.stringify({ legacy: true, refusedBeforeDispatch: true, realProvider: false }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify({ legacy: true, refusedBeforeDispatch: true }));
    return;
  }
  assert.equal(supported, true, 'New cancellation capability is required');
  let arrived = false;
  server = http.createServer((request, res) => { request.resume(); request.on('end', () => { response = res; arrived = true; }); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const plan = client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'synthetic' }], { endpoint: `http://127.0.0.1:${server.address().port}` });
  await waitFor(() => arrived, 'stalled provider');
  let queuedSettled = false;
  const queued = client.writeProfileStore('profile-test', 'history', 1, { fixture: 'queued' })
    .then(() => { queuedSettled = true; return 'committed'; }, error => { queuedSettled = true; return error.message; });
  await sleep(1800);
  assert.equal(queuedSettled, false, 'A timeout must not be reported as a confirmed result');
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify({ message: { role: 'assistant', content: 'ok' }, done: true }));
  assert.equal(await plan, 'ok');
  assert.match(await queued, /cancelled before execution/);
  assert.equal(await client.readProfileStore('profile-test', 'history'), null);

  // A SQLite lock places the write after actor dispatch but before commit.
  // Releasing it after the timeout exercises cancellation racing with commit.
  const db = path.join(root, 'state', 'browser-state.sqlite3');
  lock = spawn('/usr/bin/sqlite3', [db], { stdio: ['pipe', 'pipe', 'pipe'] });
  let locked = false, lockError = '';
  lock.stdout.on('data', data => { if (data.toString().includes('LOCKED')) locked = true; });
  lock.stderr.on('data', data => { lockError += data.toString(); });
  lock.stdin.write("BEGIN IMMEDIATE; SELECT 'LOCKED';\n");
  await waitFor(() => locked, 'SQLite fixture lock');
  const beforeSequence = client.sequence;
  let committingSettled = false;
  const committing = client.writeProfileStore('profile-test', 'history', 1, { fixture: 'committed' })
    .then(() => { committingSettled = true; return 'committed'; }, error => { committingSettled = true; return error.name; });
  await waitFor(() => client.sequence > beforeSequence, 'write admission');
  const committingSequence = beforeSequence + 1;
  await waitFor(() => queue.some(event => event.requestSequence === committingSequence), 'write dispatch');
  await sleep(1800);
  assert.equal(committingSettled, false, 'Commit in progress must await its real outcome');
  assert.ok(client.sequence > committingSequence, 'Timeout must dispatch a cancellation request');
  lock.stdin.end('COMMIT;\n.quit\n');
  await new Promise((resolve, reject) => lock.once('exit', code => code === 0 ? resolve() : reject(new Error(`SQLite fixture failed: ${lockError}`))));
  lock = undefined;
  assert.equal(await committing, 'committed');
  assert.ok(metrics.some(event => event.requestSequence === committingSequence && event.category === 'other' && event.outcome === 'resolved'));
  assert.equal((await client.readProfileStore('profile-test', 'history'))?.data?.fixture, 'committed');

  // Terminate the process with a write still queued; the SDK must not report
  // a confirmed failure or allow an immediate retry on the same client.
  arrived = false;
  const interruptedPlan = client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'synthetic' }], { endpoint: `http://127.0.0.1:${server.address().port}` }).catch(() => undefined);
  await waitFor(() => arrived, 'second stalled provider');
  let lostSettled = false;
  const lost = client.writeProfileStore('profile-test', 'session', 1, { fixture: 'not-dispatched' })
    .then(() => { lostSettled = true; return 'committed'; }, error => { lostSettled = true; return error.name; });
  await sleep(1800);
  assert.equal(lostSettled, false);
  assert.equal(client.child.kill('SIGKILL'), true);
  assert.equal(await lost, 'ProfileStoreWriteOutcomeUnknownError');
  await interruptedPlan;
  await assert.rejects(client.writeProfileStore('profile-test', 'session', 1, { fixture: 'retry' }), { name: 'ProfileStoreWriteOutcomeUnknownError' });
  await client.stop(1500).catch(() => {});
  const verifier = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
  try {
    assert.equal((await verifier.start()).state, 'ready');
    assert.equal(await verifier.readProfileStore('profile-test', 'session'), null);
  } finally { await verifier.stop(1500); }
  fs.writeFileSync(destination, JSON.stringify({ syntheticFixture: true, browserUi: false, realProvider: false,
    queuedCancelledBeforeWrite: true, actorDispatchedBeforeTimeout: true, cancellationRequestDispatched: true,
    commitRaceReportedSuccess: true, processLossReportedUnknown: true, retryBlocked: true,
    candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex') }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ queuedCancelledBeforeWrite: true, commitRaceReportedSuccess: true }));
} finally {
  if (lock) lock.kill('SIGKILL');
  if (response && !response.writableEnded) response.destroy();
  await client.stop(1500).catch(() => {});
  if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  fs.rmSync(root, { recursive: true, force: true });
} })().catch(error => { console.error(error); process.exitCode = 1; });
