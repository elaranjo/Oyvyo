// Actual V8 reachability; transport/status/terminal response are controlled.
// No native inference, browser, image accuracy or RSS acceptance claim.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), Module = require('node:module'), assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const tick = () => new Promise(resolve => setImmediate(resolve));
async function collected(ref) {
  for (let i = 0; i < 30; i++) { await tick(); global.gc(); await tick(); if (!ref.deref()) return true; }
  return false;
}
(async () => {
  assert.equal(typeof global.gc, 'function');
  const output = process.env.OYVYO_SDK_RETIREMENT_DIR; assert.ok(output); fs.mkdirSync(output, { recursive: true }); assert.ok(!fs.existsSync(path.join(output, 'results.json')));
  const canonical = path.resolve('dist/core/rust_sidecar_client.js'), compiled = path.resolve(process.env.OYVYO_SDK_COMPILED || canonical);
  const loaded = new Module(canonical, module); loaded.filename = canonical; loaded.paths = Module._nodeModulePaths(path.dirname(canonical)); loaded._compile(fs.readFileSync(compiled, 'utf8'), canonical);
  const { RustSidecarClient } = loaded.exports;
  const report = { passed: false, actualV8Gc: true, transportAndStatusAndReplyAreFixtures: true, actualRustOrModelOrBrowser: false, rssOrPrimitiveStringCollectionMeasured: false, acceptance: 'not-attested',
    frozenSha256: { [path.relative(process.cwd(), compiled)]: sha(compiled), [path.relative(process.cwd(), __filename)]: sha(__filename) }, cases: [] };
  for (const type of ['vision_analyze', 'model_chat']) for (const backpressure of [false, true]) {
    const stdin = new EventEmitter(); stdin.writable = true; let writes = 0;
    stdin.write = (wire, callback) => { const request = JSON.parse(wire); assert.equal(request.type, type); writes++; setImmediate(() => callback(null)); return !backpressure; };
    const child = { killed: false, stdin }, client = new RustSidecarClient({ executablePath: 'unused-fixture' }); client.child = child;
    client.currentStatus = { state: 'ready', capabilities: ['models.verified-load.v1', 'models.verified-runtime.v1'] };
    let payload = type === 'vision_analyze' ? { image_base64: 'PUBLIC_SYNTHETIC'.repeat(4096), prompt: 'Public target', mode: 'grounding' }
      : { messages: [{ role: 'user', content: 'PUBLIC_SYNTHETIC'.repeat(4096) }], max_tokens: 32, temperature: 0 };
    const ref = new WeakRef(payload); const promise = client.request(type, payload, 30000);
    let settled = false; const observed = promise.then(() => { settled = true; }, () => { settled = true; });
    // Positive control: the explicit fixture owner must keep the payload alive.
    const retainedWithOwner = !(await collected(ref)); assert.ok(payload); payload = undefined;
    const retiredWhilePending = await collected(ref), stillPending = !settled && client.pending.size === 1 && writes === 1;
    const row = { type, backpressure, retainedWithOwner, retiredWhilePending, stillPending, passed: retainedWithOwner && retiredWhilePending && stillPending };
    const [id, pending] = [...client.pending][0]; clearTimeout(pending.timeout); client.pending.delete(id); pending.resolve({ type: 'model_output', payload: { model_id: type === 'vision_analyze' ? 'showui-2b' : 'qwen2.5-0.5b', text: 'Public terminal fixture' } });
    await observed; assert.equal(client.pending.size, 0); assert.equal(stdin.listenerCount('drain'), 0); assert.equal(stdin.listenerCount('error'), 0); row.terminalCleanupConfirmed = true; report.cases.push(row);
  }
  report.frozenInputsUnchanged = Object.entries(report.frozenSha256).every(([file, hash]) => sha(file) === hash);
  report.passed = report.cases.every(row => row.passed) && report.frozenInputsUnchanged;
  fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify({ passed: report.passed, cases: report.cases })); if (!report.passed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
