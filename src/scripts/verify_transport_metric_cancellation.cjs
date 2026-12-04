/* Native SDK/Rust and local HTTP fixture; no real model or browser UI. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const http = require('node:http'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { RustSidecarClient } = require(process.env.OYVYO_SDK_PATH ? path.resolve(process.env.OYVYO_SDK_PATH) : '../../dist/core/rust_sidecar_client');
const binary = process.env.OYVYO_SIDECAR_PATH;
assert.ok(binary && fs.existsSync(binary));
const reportPath = process.env.OYVYO_TRANSPORT_CANCEL_REPORT;
const holdCancellation = process.env.OYVYO_QUEUE_CANCEL_HOLD === '1';
assert.ok(reportPath && !fs.existsSync(reportPath), 'Fresh report required');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-transport-cancel-'));
const requests = [], transport = [], queue = [], pending = new Set();
let firstReceived;
let abortIssued = false, secondArrivedBeforeAbort = false, queuedCancelledReachedProvider = false;
const firstArrival = new Promise(resolve => { firstReceived = resolve; });
const server = http.createServer((request, response) => {
  let body = ''; request.on('data', chunk => { body += chunk; });
  request.on('end', () => {
    const input = JSON.parse(body);
    if (input.model === 'stalled-fixture') {
      pending.add(response); response.on('close', () => pending.delete(response)); firstReceived();
    } else if (input.model === 'queued-cancelled-fixture') {
      queuedCancelledReachedProvider = true;
      response.writeHead(500); response.end();
    } else if (input.model === 'next-fixture') {
      if (!abortIssued) secondArrivedBeforeAbort = true;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ message: { role: 'assistant', content: 'fixture-ok' }, done: true }));
    } else { response.writeHead(400); response.end(); }
  });
});
const client = new RustSidecarClient({ executablePath: path.resolve(binary),
  env: { ...process.env, OYVYO_USER_DATA_DIR: root, OYVYO_BENCHMARK_NETWORK_METRICS: '1' },
  onRequestMetrics: metric => requests.push(metric), onProviderTransportMetrics: metric => transport.push(metric), onQueueMetrics: metric => queue.push(metric) });
const deadline = async promise => { let timer; try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Fixture deadline exceeded')), 10000); })]); } finally { clearTimeout(timer); } };
(async () => { try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  assert.equal((await client.start()).state, 'ready');
  const endpoint = `http://127.0.0.1:${server.address().port}`, abort = new AbortController();
  const first = client.planWithProvider('ollama', 'stalled-fixture', [{ role: 'user', content: 'private-fixture-one' }],
    { endpoint, signal: abort.signal, metricPurpose: 'task_reasoning' }).then(() => 'resolved', error => error.name);
  await deadline(firstArrival);
  const queuedAbort = new AbortController();
  const queuedCancelled = client.planWithProvider('ollama', 'queued-cancelled-fixture', [{ role: 'user', content: 'private-fixture-queued' }],
    { endpoint, signal: queuedAbort.signal, metricPurpose: 'task_effect' }).then(() => 'resolved', error => error.name);
  await new Promise(resolve => setTimeout(resolve, 100));
  queuedAbort.abort();
  if (holdCancellation) assert.equal(await deadline(queuedCancelled), 'RequestCancellationUnconfirmedError');
  const second = client.planWithProvider('ollama', 'next-fixture', [{ role: 'user', content: 'private-fixture-two' }],
    { endpoint, metricPurpose: 'conversation' });
  await new Promise(resolve => setTimeout(resolve, 250));
  abortIssued = true; abort.abort();
  if (!holdCancellation) assert.equal(await deadline(queuedCancelled), 'AbortError');
  assert.equal(await deadline(first), 'AbortError');
  assert.equal(await deadline(second), 'fixture-ok');
  assert.equal(secondArrivedBeforeAbort, false, 'The second provider request must wait until cancellation');
  assert.equal(queuedCancelledReachedProvider, false, 'A request cancelled in the queue must not reach the provider');
  await deadline(new Promise(resolve => { const check = () => transport.length >= 2 && pending.size === 0 ? resolve() : setTimeout(check, 10); check(); }));
  const firstMetric = requests.find(row => row.purpose === 'task_reasoning');
  const secondMetric = requests.find(row => row.purpose === 'conversation');
  const queuedCancelledMetric = requests.find(row => row.purpose === 'task_effect');
  assert.ok(firstMetric && secondMetric && firstMetric.requestSequence !== secondMetric.requestSequence);
  assert.ok(queuedCancelledMetric && queuedCancelledMetric.outcome === 'rejected');
  assert.equal(firstMetric.outcome, 'rejected'); assert.equal(secondMetric.outcome, 'resolved');
  assert.deepEqual(transport.filter(row => row.requestSequence === firstMetric.requestSequence).map(row => row.outcome), ['cancelled']);
  assert.deepEqual(transport.filter(row => row.requestSequence === secondMetric.requestSequence).map(row => row.outcome), ['ok']);
  const secondQueue = queue.filter(row => row.requestSequence === secondMetric.requestSequence);
  assert.equal(secondQueue.length, 1); assert.ok(secondQueue[0].durationMs >= 100, 'Queued request must include the controlled wait');
  const cancelledQueue = queue.filter(row => row.requestSequence === queuedCancelledMetric.requestSequence);
  assert.equal(cancelledQueue.length, 1);
  assert.ok(cancelledQueue[0].durationMs >= 100, 'Cancelled request must retain its queue observation');
  assert.equal(transport.filter(row => row.requestSequence === queuedCancelledMetric.requestSequence).length, 0);
  assert.equal(transport.length, 2); assert.equal(client.status.state, 'ready');
  assert.doesNotMatch(JSON.stringify({ requests, transport, queue }), /private-fixture-one|private-fixture-queued|private-fixture-two/);
  fs.writeFileSync(reportPath, JSON.stringify({ passed: true, sdkRustHttp: true, fixtureProvider: true, realModel: false,
    browserUi: false, cancellationAcknowledged: !holdCancellation, holdCancellation, queuedCancelledReachedProvider, secondArrivedBeforeAbort, peerClosed: pending.size === 0, exactCorrelation: true,
    candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'), requests, transport, queue }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ passed: true, cancelledCorrelated: true, queuedSuccessCorrelated: true }));
} finally {
  await client.stop(1500); for (const response of pending) response.destroy(); server.closeAllConnections();
  await new Promise(resolve => server.close(resolve)); fs.rmSync(root, { recursive: true, force: true });
} })().catch(error => { console.error(error); process.exitCode = 1; });
