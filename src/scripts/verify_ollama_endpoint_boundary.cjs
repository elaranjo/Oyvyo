/* Native sidecar and SDK against a loopback-only synthetic provider. */
require('ts-node/register/transpile-only');
const assert = require('node:assert/strict'), http = require('node:http'), fs = require('node:fs');
const path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const { RustSidecarClient } = require('../core/rust_sidecar_client');
const executable = process.env.OYVYO_SIDECAR_PATH, reportPath = process.env.OYVYO_ENDPOINT_REPORT;
assert(executable && path.isAbsolute(executable) && reportPath && !fs.existsSync(reportPath));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-endpoint-check-'));
let requests = 0, client;
const server = http.createServer((request, response) => {
  requests++; response.setHeader('content-type', 'application/json');
  response.end(request.url === '/api/tags' ? JSON.stringify({ models: [{ name: 'fixture' }] }) : JSON.stringify({ message: { content: 'Synthetic response' }, done: true }));
});
(async () => {
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const address = `127.0.0.1:${server.address().port}`, endpoint = `http://${address}`;
    client = new RustSidecarClient({ executablePath: executable, env: { ...process.env, OYVYO_USER_DATA_DIR: root, OYVYO_MODELS_DIR: path.join(root, 'models') } });
    assert.equal((await client.start()).state, 'ready');
    assert.deepEqual(await client.listProviderModels('ollama', endpoint), ['fixture']);
    assert.equal(await client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'Synthetic prompt' }], { endpoint }), 'Synthetic response');
    assert.equal(requests, 2);
    for (const invalid of [`http://fixture:password@${address}`, `${endpoint}/api?token=fixture`, `${endpoint}/api#fragment`]) {
      await assert.rejects(client.listProviderModels('ollama', invalid), /invalid Ollama endpoint/);
      await assert.rejects(client.planWithProvider('ollama', 'fixture', [{ role: 'user', content: 'Synthetic prompt' }], { endpoint: invalid }), /invalid Ollama endpoint/);
      assert.equal(requests, 2);
    }
    const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    const report = { passed: true, actualSidecarAndSdk: true, loopbackProviderFixture: true, realModel: false,
      validRequests: requests, invalidEndpoints: 3, rejectedOperations: 6, invalidNetworkRequests: 0,
      sourceSha256: sha('crates/oyvyo-agent-sidecar/src/providers.rs'), sidecarSha256: sha(executable), collectorSha256: sha(__filename) };
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', { flag: 'wx' }); console.log(JSON.stringify(report));
  } catch (error) { console.error(error); process.exitCode = 1; }
  finally { await client?.stop(); server.closeAllConnections(); if (server.listening) await new Promise(resolve => server.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); }
})();
