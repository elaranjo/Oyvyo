/* Consumer compatibility proof: current native producer, with only the
 * verified-load hello capability removed by a declared transport fixture.
 * This is not an execution of an historical sidecar binary. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { Transform } = require('node:stream');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');

const binary = path.resolve(process.env.OYVYO_SIDECAR_PATH || 'target/release/oyvyo-agent');
const output = path.resolve(process.env.OYVYO_VERIFIED_CONSUMER_REPORT_DIR || '.local/evidence/complete-agent-architecture/verified-model-consumer/native-compatibility');
assert.ok(fs.existsSync(binary));
fs.mkdirSync(output, { recursive: true });
assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const missingCapability = process.env.OYVYO_MISSING_MODEL_CAPABILITY || 'models.verified-load.v1';
assert.ok(['models.verified-load.v1', 'models.verified-runtime.v1'].includes(missingCapability));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-verified-consumer-'));
const requests = [];
const report = {
  schemaVersion: 1, createdAt: new Date().toISOString(), acceptance: 'not-attested',
  producerSha256: hash(binary), sdkSha256: hash('dist/core/rust_sidecar_client.js'), scriptSha256: hash(__filename),
  fixture: `current native producer with only ${missingCapability} removed from hello`,
  missingCapability,
  historicalProducerExecuted: false, realInference: false, trials: [],
};
fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
let native, exit;
const client = new RustSidecarClient({ executablePath: binary, env: { ...process.env, OYVYO_USER_DATA_DIR: root, OYVYO_MODELS_DIR: path.join(root, 'models') },
  spawnProcess(file, args, options) {
    native = spawn(file, args, options);
    exit = new Promise(resolve => native.once('exit', (code, signal) => resolve({ code, signal })));
    const write = native.stdin.write.bind(native.stdin);
    native.stdin.write = (chunk, ...rest) => {
      for (const line of String(chunk).trim().split('\n')) requests.push(JSON.parse(line));
      return write(chunk, ...rest);
    };
    let buffered = '';
    const filtered = new Transform({ transform(chunk, encoding, done) {
      try {
        buffered += chunk.toString('utf8');
        assert.ok(Buffer.byteLength(buffered) <= 8 * 1024 * 1024, 'Fixture line limit');
        let end;
        while ((end = buffered.indexOf('\n')) !== -1) {
          const envelope = JSON.parse(buffered.slice(0, end)); buffered = buffered.slice(end + 1);
          if (envelope.response?.type === 'hello') {
            assert.ok(envelope.response.payload.capabilities.includes(missingCapability));
            envelope.response.payload.capabilities = envelope.response.payload.capabilities.filter(cap => cap !== missingCapability);
            report.helloCapabilityFiltered = true;
          }
          this.push(JSON.stringify(envelope) + '\n');
        }
        done();
      } catch (error) { done(error); }
    } });
    native.stdout.pipe(filtered);
    native.stdout = filtered;
    return native;
  },
});

async function denied(label, run) {
  const before = requests.length;
  await assert.rejects(run(), error => error.message === `Rust sidecar does not provide ${missingCapability}`);
  assert.equal(requests.length, before, 'Protected request must not reach the producer');
  report.trials.push({ label, refusedBeforeTransport: true });
}

(async () => {
  try {
    assert.equal((await client.start()).state, 'ready');
    assert.equal(report.helloCapabilityFiltered, true);
    for (const type of ['model_load', 'model_chat', 'vision_analyze', 'agent_next_action']) {
      await denied(`public transport ${type}`, () => client.request(type, { model_id: 'qwen2.5-0.5b', task_id: 'compat' }));
    }
    await denied('Qwen load', () => client.loadModel('qwen2.5-0.5b'));
    await denied('ShowUI load', () => client.loadModel('showui-2b'));
    await denied('Qwen inference', () => client.chatWithModel([{ role: 'user', content: 'Public compatibility probe' }]));
    await denied('ShowUI inference', () => client.analyzeWithVision('fixture', 'fixture'));
    await client.startTask('compat', 'Inspect public facts', false, 'profile', 'tab');
    const scope = { profileId: 'profile', tabId: 'tab' };
    await denied('native planning', () => client.nextTaskAction('compat', scope));
    await denied('external planning with native review', () => client.nextTaskAction('compat', scope, { provider: 'ollama', model: 'fixture' }));
    assert.equal((await client.request('ping')).type, 'pong');
    await client.unloadModel('qwen2.5-0.5b');
    await client.cancelModelDownload('qwen2.5-0.5b');
    await client.request('cancel', { target_request_id: 'absent-compat-request' });
    await client.cancelTask('compat', 'cancelled');
    report.passiveAndCleanupAccepted = true;
    await client.stop(3000);
    const terminal = await exit;
    assert.deepEqual(terminal, { code: 0, signal: null });
    report.gracefulShutdown = true;
    report.requestTypes = requests.map(request => request.type);
    assert.ok(report.requestTypes.includes('shutdown'));
    report.result = 'passed';
  } catch (error) {
    report.result = 'failed'; report.error = String(error.message); process.exitCode = 1;
  } finally {
    await client.stop(3000);
    report.producerStopped = !native || native.exitCode !== null || native.signalCode !== null;
    if (!report.producerStopped) { process.exitCode = 1; report.result = 'failed'; }
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    fs.rmSync(root, { recursive: true, force: true });
    console.log(JSON.stringify({ result: report.result, trials: report.trials.length, fixture: report.fixture, producerStopped: report.producerStopped }));
  }
})();
