/* Real SDK and Rust sidecar with a local HTTP fixture; no browser or real model. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const http = require('node:http'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = path.resolve(process.env.OYVYO_SIDECAR_PATH || 'target/release/oyvyo-agent');
const reportPath = process.env.OYVYO_CAPABILITY_AUTH_REPORT;
assert.ok(fs.existsSync(binary) && reportPath && !fs.existsSync(reportPath));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-capability-auth-'));
let status = 401, received = 0;
const server = http.createServer((request, response) => {
  request.resume(); request.on('end', () => { received++; response.writeHead(status, { 'content-type': 'application/json' }); response.end('{"error":"synthetic"}'); });
});
const client = new RustSidecarClient({ executablePath: binary, env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
(async () => { try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  assert.equal((await client.start()).state, 'ready');
  const endpoint = `http://127.0.0.1:${server.address().port}`;
  const policy = { profileId: 'fixture-profile', revision: 'fixture-policy', allowRemoteScreenshots: true };
  for (let i = 0; i < 2; i++) await assert.rejects(
    client.resolveModelCapabilities('ollama', 'fixture-model', policy.profileId, policy, { endpoint, timeoutMs: 5000 }),
    error => error instanceof Error && error.message === 'provider authentication failed');
  assert.equal(received, 2, 'The SDK must not cache an authentication failure as model incapability');
  status = 503;
  await assert.rejects(client.resolveModelCapabilities('ollama', 'fixture-model', policy.profileId, policy, { endpoint, timeoutMs: 5000 }),
    error => error instanceof Error && error.message !== 'provider authentication failed');
  assert.ok(received > 2);
  const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  fs.writeFileSync(reportPath, JSON.stringify({ passed: true, sdkRustHttp: true, fixtureProvider: true, browserUi: false,
    realModel: false, authRequests: 2, totalRequests: received, authError: 'provider authentication failed',
    nonAuthErrorDistinguished: true, sha256: { script: hash(__filename), sidecar: hash(binary), sdk: hash('dist/core/rust_sidecar_client.js') } }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ passed: true, authRequests: 2, totalRequests: received }));
} finally {
  await client.stop(1500); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
  fs.rmSync(root, { recursive: true, force: true });
} })().catch(error => { console.error(error); process.exitCode = 1; });
