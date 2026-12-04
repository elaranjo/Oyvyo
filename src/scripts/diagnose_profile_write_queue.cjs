/* Isolated SDK/Rust diagnostic using a local stalled HTTP fixture and temporary DB. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');

const binary = process.env.OYVYO_SIDECAR_PATH;
const destination = process.env.OYVYO_QUEUE_WRITE_REPORT;
assert.ok(binary && fs.existsSync(binary) && destination && !fs.existsSync(destination));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-queue-write-'));
const requests = [], queue = [];
let providerResponse, arrived;
const providerArrived = new Promise(resolve => { arrived = resolve; });
const server = http.createServer((request, response) => {
  request.resume();
  request.on('end', () => { providerResponse = response; arrived(); });
});
const client = new RustSidecarClient({ executablePath: path.resolve(binary),
  env: { ...process.env, OYVYO_USER_DATA_DIR: root, OYVYO_BENCHMARK_NETWORK_METRICS: '1' },
  onRequestMetrics: event => requests.push(event), onQueueMetrics: event => queue.push(event) });
const deadline = async promise => { let timer; try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Fixture deadline exceeded')), 10000); })]); } finally { clearTimeout(timer); } };
(async () => { try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  assert.equal((await client.start()).state, 'ready');
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  const plan = client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'synthetic' }], { endpoint });
  await deadline(providerArrived);
  const startIndex = requests.length;
  const write = client.writeProfileStore('profile-test', 'history', 1, { fixture: 'synthetic' }).then(() => 'resolved', error => error.name);
  const writeOutcome = await deadline(write);
  assert.notEqual(writeOutcome, 'resolved', 'Write should exceed the SDK timeout while the actor is blocked');
  providerResponse.setHeader('content-type', 'application/json');
  providerResponse.end(JSON.stringify({ message: { role: 'assistant', content: 'ok' }, done: true }));
  assert.equal(await deadline(plan), 'ok');
  const stored = await deadline(client.readProfileStore('profile-test', 'history'));
  const writeMetric = requests.slice(startIndex).find(item => item.category === 'other' && item.outcome === 'rejected');
  assert.ok(writeMetric?.requestSequence);
  const queueMetric = queue.find(item => item.requestSequence === writeMetric.requestSequence);
  assert.ok(queueMetric && queueMetric.durationMs >= 1000);
  const lateWriteObserved = stored?.data?.fixture === 'synthetic';
  fs.writeFileSync(destination, JSON.stringify({ schemaVersion: 1, syntheticFixture: true, browserUi: false, realProvider: false,
    writeOutcome, lateWriteObserved, queueMs: queueMetric.durationMs, requestMs: writeMetric.durationMs,
    candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex') }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ writeOutcome, lateWriteObserved, queueMs: queueMetric.durationMs }));
} finally {
  if (providerResponse && !providerResponse.writableEnded) providerResponse.destroy();
  await client.stop(1500); server.closeAllConnections();
  await new Promise(resolve => server.close(resolve)); fs.rmSync(root, { recursive: true, force: true });
} })().catch(error => { console.error(error); process.exitCode = 1; });
