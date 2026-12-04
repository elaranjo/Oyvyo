/* Verify sidecar inbox and bounded provider-worker wait metrics with local fixtures only. */
const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const binary = path.resolve(process.argv[2] || process.env.OYVYO_SIDECAR_PATH || 'target/release/oyvyo-agent');
if (!fs.existsSync(binary) || !fs.statSync(binary).isFile()) throw new Error('Sidecar executable is missing.');
const delayMs = 300;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-queue-stage-'));
let active = 0;
let maxConcurrent = 0;
let providerRequests = 0;
const server = http.createServer(async (_request, response) => {
  providerRequests++;
  active++;
  maxConcurrent = Math.max(maxConcurrent, active);
  await new Promise(resolve => setTimeout(resolve, delayMs));
  const body = JSON.stringify({ message: { content: 'synthetic answer' } });
  response.writeHead(200, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), connection: 'close' });
  response.end(body, () => { active--; });
});

function run() {
  return new Promise((resolve, reject) => {
    const metrics = [];
    const pending = new Map();
    let sequence = 0;
    let failed = false;
    const child = spawn(binary, [], { stdio: ['pipe', 'pipe', 'pipe'], env: {
      ...process.env,
      OYVYO_USER_DATA_DIR: profile,
      OYVYO_BENCHMARK_NETWORK_METRICS: '1',
    } });
    const stdout = readline.createInterface({ input: child.stdout });
    const stderr = readline.createInterface({ input: child.stderr });
    const fail = error => {
      if (failed) return;
      failed = true;
      for (const item of pending.values()) { clearTimeout(item.timer); item.reject(error); }
      pending.clear();
      if (child.exitCode === null) child.kill();
      reject(error);
    };
    stdout.on('line', line => {
      let envelope;
      try { envelope = JSON.parse(line); } catch { return fail(new Error('Sidecar returned malformed JSON.')); }
      const entry = pending.get(envelope.request_id);
      if (!entry) return;
      pending.delete(envelope.request_id);
      clearTimeout(entry.timer);
      if (envelope.error) entry.reject(new Error('Sidecar rejected a synthetic request.'));
      else entry.resolve(envelope.response);
    });
    stderr.on('line', line => {
      const match = /^OYVYO_QUEUE_METRIC (\d{1,6}) (\d{1,12})(?: (inbox|provider_worker))?$/.exec(line);
      if (match) metrics.push({ durationMs: Number(match[1]), requestSequence: Number(match[2]), stage: match[3] || 'inbox' });
    });
    child.once('error', fail);
    child.once('exit', code => { if (!failed && pending.size) fail(new Error(`Sidecar exited early (${code}).`)); });
    const request = (requestId, type, payload, timeoutMs = 10_000) => {
      const result = new Promise((resolveRequest, rejectRequest) => {
        const timer = setTimeout(() => { pending.delete(requestId); rejectRequest(new Error('Sidecar request timed out.')); }, timeoutMs);
        pending.set(requestId, { resolve: resolveRequest, reject: rejectRequest, timer });
      });
      child.stdin.write(`${JSON.stringify({ protocol_version: 2, request_id: requestId, type, payload })}\n`);
      return result;
    };
    (async () => {
      const hello = await request('hello-1', 'hello', { supported_versions: [2] });
      assert.equal(hello?.type, 'hello');
      const port = server.address().port;
      const plans = await Promise.all(Array.from({ length: 3 }, (_, index) => {
        const id = `electron-${++sequence}`;
        return request(id, 'macro_plan', {
          provider: 'ollama', endpoint: `http://127.0.0.1:${port}`, model: 'synthetic-fixture',
          messages: [{ role: 'user', content: 'synthetic request' }], schema: null,
        }).then(response => ({ id, response }));
      }));
      for (const item of plans) {
        assert.equal(item.response?.type, 'macro_plan_output');
        assert.equal(item.response?.payload?.text, 'synthetic answer');
      }
      const shutdown = await request('shutdown-1', 'shutdown', undefined);
      assert.equal(shutdown?.type, 'shutdown_accepted');
      child.stdin.end();
      await new Promise((resolveExit, rejectExit) => {
        const timer = setTimeout(() => rejectExit(new Error('Sidecar did not shut down cleanly.')), 5_000);
        child.once('exit', code => { clearTimeout(timer); code === 0 ? resolveExit() : rejectExit(new Error(`Sidecar exited (${code}).`)); });
      });
      assert.equal(providerRequests, 3);
      assert.equal(maxConcurrent, 2);
      const byRequest = new Map();
      for (const metric of metrics) {
        const stages = byRequest.get(metric.requestSequence) || [];
        stages.push(metric);
        byRequest.set(metric.requestSequence, stages);
      }
      assert.equal(byRequest.size, 3);
      for (let id = 1; id <= 3; id++) {
        const stages = (byRequest.get(id) || []).map(row => row.stage).sort();
        assert.deepEqual(stages, ['inbox', 'provider_worker']);
      }
      const workerWaits = metrics.filter(row => row.stage === 'provider_worker');
      assert.ok(workerWaits.some(row => row.durationMs >= Math.floor(delayMs / 2)), 'queued request should expose worker wait');
      const report = {
        schemaVersion: 1,
        outcome: 'passed',
        target: `${process.platform}-${process.arch}`,
        sidecarSha256: createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),
        provider: 'synthetic Ollama-compatible HTTP fixture on loopback',
        externalNetworkUsed: false,
        normalProfileTouched: false,
        providerRequests,
        maxConcurrentProviderRequests: maxConcurrent,
        fixtureDelayMs: delayMs,
        queueMetrics: metrics.sort((a, b) => a.requestSequence - b.requestSequence || a.stage.localeCompare(b.stage)),
        assertions: { allRequestsCorrelatedBySequence: true, inboxAndWorkerStagesObserved: true, queuedWorkerDelayObserved: true, gracefulShutdown: true },
      };
      resolve(report);
    })().catch(fail);
  });
}

server.listen(0, '127.0.0.1', async () => {
  try {
    const report = await run();
    const output = process.argv[3];
    if (output) fs.writeFileSync(path.resolve(output), `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    console.log(JSON.stringify(report));
  } catch (error) {
    console.error(`Queue stage smoke failed: ${error instanceof Error ? error.message : 'unknown'}`);
    process.exitCode = 1;
  } finally {
    await new Promise(resolveClose => server.close(resolveClose));
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
