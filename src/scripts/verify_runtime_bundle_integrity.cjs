/* Current native/SDK + installed Qwen, with distinct runtime copies only.
 * Negative fixtures are corrupt/missing inventories, not an authenticity proof. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = path.resolve(process.env.OYVYO_SIDECAR_PATH || 'target/release/oyvyo-agent');
const runtime = path.resolve(process.env.OYVYO_LLAMA_SERVER || 'build-resources/llama-runtime/llama-server');
const models = process.env.OYVYO_MODELS_DIR; assert.ok(models && fs.existsSync(models));
assert.ok(['darwin', 'linux'].includes(process.platform));
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-runtime-integrity-'));
const output = path.resolve(process.env.OYVYO_RUNTIME_BUNDLE_REPORT_DIR || '.local/evidence/complete-agent-architecture/native-runtime-integrity/native-final');
fs.mkdirSync(output, { recursive: true }); assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(runtime), 'oyvyo-runtime-manifest.json'), 'utf8'));
const originals = Object.fromEntries(['oyvyo-runtime-manifest.json', ...Object.keys(manifest.files)].map(name => [name, hash(path.join(path.dirname(runtime), name))]));
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), acceptance: 'not-attested', scriptSha256: hash(__filename), candidateSha256: hash(binary), sdkSha256: hash('dist/core/rust_sidecar_client.js'), llamaRuntimeSha256: hash(runtime), originalRuntimeFilesSha256: originals,
  realInference: true, historicalProducerExecuted: false, installedPackageExecuted: false, runtimeCopiesOnly: true, trials: [], emergencyCleanup: 0 };
fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
const save = () => fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
let client;
const children = pid => execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n').map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(m => m && Number(m[2]) === pid && path.basename(m[3]) === path.basename(runtime)).map(m => Number(m[1]));
async function connect(directory, label) {
  client = new RustSidecarClient({ executablePath: binary, env: { ...process.env, OYVYO_USER_DATA_DIR: path.join(root, 'data-' + label), OYVYO_MODELS_DIR: models, OYVYO_LLAMA_SERVER: path.join(directory, path.basename(runtime)) } });
  assert.equal((await client.start()).state, 'ready'); assert.ok(client.status.capabilities.includes('models.verified-runtime.v1'));
  return client.child;
}
function copy(label) {
  const directory = path.join(root, label); fs.cpSync(path.dirname(runtime), directory, { recursive: true, dereference: false, mode: fs.constants.COPYFILE_FICLONE });
  for (const name of Object.keys(originals)) { const source = fs.statSync(path.join(path.dirname(runtime), name)), copied = fs.statSync(path.join(directory, name)); assert.ok(source.dev !== copied.dev || source.ino !== copied.ino, 'Must not hardlink originals'); }
  return directory;
}
async function stop(native) { await client.stop(5000); assert.equal(native.exitCode, 0); assert.equal(native.killed, false); assert.deepEqual(children(native.pid), []); client = undefined; }
(async () => {
  try {
    for (const kind of ['missing-manifest', 'executable-hash', 'library-hash', 'wrong-target', 'symlink-library']) {
      const directory = copy(kind); const marker = path.join(directory, 'sentinel-ran');
      const library = Object.keys(manifest.files).find(name => /\.(dylib|so(?:\.[0-9.]+)?)$/.test(name)); assert.ok(library);
      if (kind === 'missing-manifest') fs.rmSync(path.join(directory, 'oyvyo-runtime-manifest.json'));
      if (kind === 'executable-hash') {
        const exe = path.join(directory, path.basename(runtime)); const size = fs.statSync(exe).size;
        const sentinel = Buffer.from('#!/bin/sh\ntouch "' + marker + '"\nexit 1\n'); assert.ok(sentinel.length < size);
        fs.writeFileSync(exe, Buffer.concat([sentinel, Buffer.alloc(size - sentinel.length)])); fs.chmodSync(exe, 0o700);
      }
      if (kind === 'library-hash') { const p = path.join(directory, library); const bytes = fs.readFileSync(p); bytes[0] ^= 1; fs.writeFileSync(p, bytes); }
      if (kind === 'wrong-target') { const p = path.join(directory, 'oyvyo-runtime-manifest.json'); const m = JSON.parse(fs.readFileSync(p)); m.arch = 'unapproved'; fs.writeFileSync(p, JSON.stringify(m)); }
      if (kind === 'symlink-library') { fs.rmSync(path.join(directory, library)); fs.symlinkSync(path.join(path.dirname(runtime), library), path.join(directory, library)); }
      const native = await connect(directory, kind); const result = await client.loadModel('qwen2.5-0.5b').then(() => ({ loaded: true }), error => ({ error: error.message }));
      assert.ok(result.error?.includes('runtime'), JSON.stringify(result)); assert.equal(fs.existsSync(marker), false); assert.deepEqual(children(native.pid), []);
      const row = { kind, nativeRefusal: result.error, noLoadedResponse: true, noWorkerAfterRejection: true, sentinelNotRun: true }; report.trials.push(row);
      await stop(native); row.gracefulExit0 = true; save();
    }
    const directory = copy('real-qwen'); const native = await connect(directory, 'real-qwen');
    await client.loadModel('qwen2.5-0.5b'); const workers = children(native.pid); assert.equal(workers.length, 1);
    const schema = { type: 'object', properties: { state: { type: 'string', enum: ['ready'] } }, required: ['state'], additionalProperties: false };
    assert.deepEqual(JSON.parse(await client.chatWithModel([{ role: 'user', content: 'Return state ready.' }], { schema, max_tokens: 32, temperature: 0 })), { state: 'ready' });
    const library = Object.keys(manifest.files).find(name => /\.(dylib|so(?:\.[0-9.]+)?)$/.test(name)); const p = path.join(directory, library), stats = fs.statSync(p);
    // Only metadata of the copied mapped library changes; original bytes and mapped code are untouched.
    fs.utimesSync(p, stats.atime, new Date(stats.mtimeMs + 2000));
    await assert.rejects(client.chatWithModel([{ role: 'user', content: 'Return state ready.' }], { schema, max_tokens: 32 }), /verified runtime artifacts changed/);
    assert.deepEqual(children(native.pid), []);
    report.trials.push({ kind: 'copied-real-runtime', pinnedBundleLoadAndRealQwenInference: true, copiedLibraryMetadataChangeRefused: true, workerStoppedBeforeCleanup: true });
    await stop(native);
    for (const [name, digest] of Object.entries(originals)) assert.equal(hash(path.join(path.dirname(runtime), name)), digest);
    report.originalRuntimeHashesPreserved = true; report.passed = true; report.completed = true;
  } catch (error) { report.passed = false; report.error = String(error.stack || error); process.exitCode = 1; }
  finally { await client?.stop(5000).catch(() => {}); save(); fs.rmSync(root, { recursive: true, force: true }); console.log(JSON.stringify({ passed: report.passed, trials: report.trials.length, originalRuntimeHashesPreserved: report.originalRuntimeHashesPreserved })); }
})();
