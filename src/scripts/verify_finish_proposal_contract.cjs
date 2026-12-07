/* Native/SDK contract proof with a declared loopback fixture planner.
 * No model inference/browser execution or semantic acceptance claim. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = path.resolve(process.env.OYVYO_SIDECAR_PATH || 'target/release/oyvyo-agent');
const output = path.resolve(process.env.OYVYO_FINISH_PROPOSAL_REPORT_DIR || '.local/evidence/complete-agent-architecture/finish-proposal-contract/native-final');
fs.mkdirSync(output, { recursive: true }); assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Use a fresh report directory');
const hash = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), scriptSha256: hash(__filename), candidateSha256: hash(binary), sdkSha256: hash('dist/core/rust_sidecar_client.js'), acceptance: 'not-attested', planner: 'synthetic loopback finish proposal', modelInference: false, browserActions: false, trials: [] };
fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-finish-contract-'));
const quote = 'The requested public record is available';
let calls = 0;
const server = http.createServer(async (request, response) => {
  for await (const chunk of request) void chunk;
  calls++;
  response.setHeader('content-type', 'application/json');
  response.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify({ action_type: 'finish', target_id: null, x: null, y: null, value: quote, thought: quote, effect_dependency: 'independent' }) }, done: true }));
});
const client = new RustSidecarClient({ executablePath: binary, env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
(async () => {
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    assert.equal((await client.start()).state, 'ready'); const native = client.child;
    for (const matching of [true, false]) {
      const id = matching ? 'current-fact' : 'invented-fact';
      await client.startTask(id, 'Check whether the requested public record is available', false, 'profile', 'tab');
      await client.observeTask(id, { profileId: 'profile', tabId: 'tab', generation: 1, url: 'https://contract.invalid', title: 'Public records', pageText: matching ? quote : 'No requested public record has been published.', fields: [], nodes: [] });
      const result = await client.request('agent_next_action', { task_id: id, action_planner: { provider: 'ollama', endpoint: `http://127.0.0.1:${server.address().port}`, model: 'fixture' } }, 30000);
      const state = await client.getTaskState(id);
      assert.notEqual(state.status, 'Completed'); assert.equal(state.step_count, 0);
      if (matching) { assert.equal(result.type, 'agent_action'); assert.equal(result.payload.action.action_type, 'finish'); assert.equal(result.payload.expected_outcome, null); assert.equal(state.status, 'Planning'); }
      else assert.ok(result.type !== 'agent_action' || result.payload.action.action_type !== 'finish', 'Absent quote must not enter pending completion');
      report.trials.push({ matchingCurrentQuote: matching, responseType: result.type, actionType: result.payload?.action?.action_type ?? null, state: state.status, neverCompleted: true, noOperationalStep: true });
      await client.cancelTask(id, 'cancelled');
    }
    await client.stop(5000); assert.equal(native.exitCode, 0); assert.equal(native.killed, false);
    report.gracefulExit0 = true; report.plannerCalls = calls; report.passed = true;
  } catch (error) { report.passed = false; report.error = String(error.stack || error); process.exitCode = 1; }
  finally {
    await client.stop(5000); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n'); fs.rmSync(root, { recursive: true, force: true });
    console.log(JSON.stringify({ passed: report.passed, trials: report.trials.length, modelInference: false }));
  }
})();
