/* Verify packaged sidecar phase metrics with one local synthetic planner response. */
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');

const appBundle = path.resolve(process.env.OYVYO_APP_BUNDLE || '/Applications/Oyvyo.app');
const executablePath = path.resolve(process.env.OYVYO_SIDECAR_PATH || path.join(appBundle, 'Contents/Resources/bin/oyvyo-agent'));
const reportPath = process.env.OYVYO_PROVIDER_PHASE_REPORT
  ? path.resolve(process.env.OYVYO_PROVIDER_PHASE_REPORT)
  : path.resolve('.local/evidence/complete-agent-architecture/boot-external-models-20261201/10-7-provider-phase-metric-packaged-smoke.json');
assert.ok(!fs.existsSync(reportPath), 'Use a fresh report path');

const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const temporaryData = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-provider-phase-'));
const quote = 'The requested public record is available';
let requestCount = 0;
const server = http.createServer(async (_request, response) => {
  for await (const _chunk of _request) { /* Do not retain the synthetic prompt. */ }
  requestCount += 1;
  const content = JSON.stringify({ action_type: 'finish', target_id: null, x: null, y: null,
    value: quote, thought: quote, effect_dependency: 'independent' });
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify({ message: { role: 'assistant', content }, done: true }));
});
const transportMetrics = [];
const client = new RustSidecarClient({ executablePath,
  env: { ...process.env, OYVYO_USER_DATA_DIR: temporaryData, OYVYO_BENCHMARK_NETWORK_METRICS: '1' },
  onProviderTransportMetrics: metric => transportMetrics.push(metric),
});
let sidecarHash;
let normalShutdown = false;
let passed = false;
let failure = null;

(async () => {
  try {
    sidecarHash = hash(executablePath);
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    assert.equal((await client.start()).state, 'ready');
    const native = client.child;
    const scope = { profileId: 'synthetic-profile', tabId: 'synthetic-tab' };
    await client.startTask('phase-metric-task', 'Check whether the requested public record is available',
      false, scope.profileId, scope.tabId, 'direct_local_action', 8);
    await client.observeTask('phase-metric-task', { ...scope, generation: 1,
      url: 'https://fixture.invalid', title: 'Synthetic public records', pageText: quote,
      fields: [], nodes: [] });
    const result = await client.request('agent_next_action', {
      task_id: 'phase-metric-task',
      action_planner: { provider: 'ollama', endpoint: `http://127.0.0.1:${server.address().port}`, model: 'synthetic-phase-fixture' },
    }, 30000);
    assert.equal(result.type, 'agent_action');
    assert.equal(result.payload?.action?.action_type, 'finish');
    assert.equal(client.getTaskState ? (await client.getTaskState('phase-metric-task')).status : 'unknown', 'Planning');
    assert.equal(requestCount, 1);
    assert.equal(transportMetrics.length, 1);
    assert.equal(transportMetrics[0].planningPhase, 'external_planning');
    assert.equal(transportMetrics[0].outcome, 'ok');
    assert.equal(transportMetrics[0].imageCount, 0);
    await client.cancelTask('phase-metric-task', 'Synthetic phase metric verification complete');
    await client.stop(5000);
    normalShutdown = native.exitCode === 0 && !native.killed;
    assert.equal(normalShutdown, true);
    passed = true;
  } catch (error) {
    failure = error instanceof Error ? error.name : 'unknown';
  } finally {
    await client.stop(5000);
    if (server.listening) {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    fs.rmSync(temporaryData, { recursive: true, force: true });
    const report = {
      schemaVersion: 1,
      status: passed ? 'passed' : 'failed',
      scenario: 'single synthetic finish proposal; no browser dispatch or hosted model inference',
      platform: process.platform,
      arch: process.arch,
      appAsarSha256: hash(path.join(appBundle, 'Contents/Resources/app.asar')),
      sidecarSha256: sidecarHash,
      localProviderRequests: requestCount,
      transportMetrics: transportMetrics.map(({ durationMs, outcome, requestSequence, requestBodyBytes,
        responseBodyBytes, imageCount, imageBase64Bytes, planningPhase }) => ({ durationMs, outcome,
        requestSequence, requestBodyBytes, responseBodyBytes, imageCount, imageBase64Bytes, planningPhase })),
      normalShutdown,
      temporaryProfileRemoved: !fs.existsSync(temporaryData),
      ...(failure ? { failureCategory: failure } : {}),
      acceptance: passed ? 'focused packaged telemetry verification only' : 'not_attested',
    };
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
    process.stdout.write(`${JSON.stringify({ status: report.status, planningPhase: report.transportMetrics[0]?.planningPhase,
      durationMs: report.transportMetrics[0]?.durationMs, appAsarSha256: report.appAsarSha256, sidecarSha256: report.sidecarSha256 })}\n`);
    if (!passed) process.exitCode = 1;
  }
})();
