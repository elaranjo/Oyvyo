// Actual V8 reachability, controlled SDK. No model/browser/RSS acceptance claim.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const Module = require('node:module');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const tick = () => new Promise(resolve => setImmediate(resolve));
async function collect(reference) {
  for (let round = 0; round < 20; round++) {
    await tick(); global.gc(); await tick();
    if (!reference.deref()) return true;
  }
  return false;
}
(async () => {
  assert.equal(typeof global.gc, 'function', 'Run node --expose-gc');
  const output = path.resolve(process.env.OYVYO_REASONING_RETIREMENT_DIR);
  fs.mkdirSync(output, { recursive: true });
  assert(!fs.existsSync(path.join(output, 'results.json')));
  const compiled = path.resolve(process.env.OYVYO_REASONING_COMPILED || 'dist/ai/embedded_models.js');
  const canonical = path.resolve('dist/ai/embedded_models.js');
  // Explicit historical bytes, same dependency resolution as the current compiled module.
  const loaded = new Module(canonical, module);
  loaded.filename = canonical; loaded.paths = Module._nodeModulePaths(path.dirname(canonical));
  loaded._compile(fs.readFileSync(compiled, 'utf8'), canonical);
  const { EmbeddedModels } = loaded.exports;
  const report = { passed: false, acceptance: 'not-attested', actualV8Gc: true,
    sdk: 'controlled pending promise', actualModel: false, browser: false,
    compiledPath: path.relative(process.cwd(), compiled),
    frozenSha256: { [path.relative(process.cwd(), compiled)]: sha(compiled),
      [path.relative(process.cwd(), __filename)]: sha(__filename) }, cases: [] };
  let finish, calls = 0;
  const sidecar = { status: { state: 'ready', capabilities: ['models.qwen-chat'] },
    getModelDownloadStatus: async model_id => ({ model_id, status: 'installed' }),
    loadModel: async () => {}, unloadModel: async () => {},
    chatWithModel: async () => { calls++; return calls === 1 ? new Promise(resolve => { finish = resolve; }) : 'fresh'; } };
  const model = new EmbeddedModels({ getSidecar: () => sidecar });
  let first;
  try {
    assert(await model.ensureReady());
    first = model.chat({ messages: [{ role: 'user', content: 'Public blocking fixture' }] });
    while (!finish) await tick();
    for (const name of ['caller-abort', 'timeout']) {
      const abort = new AbortController();
      let reference;
      const parse = JSON.parse;
      JSON.parse = function (text, ...args) { const value = parse(text, ...args); reference = new WeakRef(value); return value; };
      let pending;
      try { pending = model.chat({ messages: [{ role: 'user', content: 'Public queued fixture' }],
        schema: { type: 'object', description: 'Synthetic public schema' }, signal: abort.signal }); }
      finally { JSON.parse = parse; }
      assert(reference?.deref(), 'Schema snapshot was not observed');
      // Positive: the live queued payload is reachable while waiting.
      const retainedBefore = !(await collect(reference));
      const rejected = pending.then(() => 'unexpected-success', error => error.name);
      abort.abort(name === 'timeout' ? new DOMException('Public timeout', 'TimeoutError') : undefined);
      const rejection = await rejected;
      const releasedAfter = await collect(reference);
      report.cases.push({ name, retainedBefore, releasedAfter, rejection, rpcCount: calls,
        passed: retainedBefore && releasedAfter && calls === 1 && rejection === (name === 'timeout' ? 'TimeoutError' : 'AbortError') });
    }
    finish('first'); await first; await model.inferenceQueue;
    assert.equal((await model.chat({ messages: [{ role: 'user', content: 'Public fresh fixture' }] })).response, 'fresh');
    report.onlyFreshCallDispatched = calls === 2;
    report.passed = report.cases.every(row => row.passed) && report.onlyFreshCallDispatched;
  } catch (error) { report.error = String(error.stack || error); }
  finally {
    if (finish) finish('cleanup');
    await first?.catch(() => {}); await model.unload(true);
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
  }
  console.log(JSON.stringify(report));
  if (!report.passed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
