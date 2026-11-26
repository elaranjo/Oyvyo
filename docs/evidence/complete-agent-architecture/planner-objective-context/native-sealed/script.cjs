/* Native SDK/Rust/loopback transport proof; synthetic planner, no browser actions or real model quality. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const crypto = require('node:crypto');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = process.env.OYVYO_SIDECAR_PATH;
const reportDir = process.env.OYVYO_OBJECTIVE_REPORT_DIR;
assert.ok(binary && fs.existsSync(binary), 'Explicit candidate sidecar required');
assert.ok(reportDir && !fs.existsSync(reportDir), 'Fresh report directory required');
fs.mkdirSync(reportDir, { recursive: true });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-objective-context-'));
const goal = `${'Inspecione os detalhes públicos do relatório. '.repeat(45)}\nRESTRIÇÃO FINAL: não enviar, excluir ou compartilhar; preserve café ☔.`;
let calls = 0;
const failures = [];
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', () => {
    try {
      calls++;
      const input = JSON.parse(body), prompt = input.messages.at(-1).content;
      assert.equal(req.url, '/api/chat');
      assert.ok(prompt.includes(`TASK:\n${goal}\nCURRENT PAGE:`));
      assert.ok(Buffer.byteLength(prompt) <= 7000);
      assert.ok(prompt.includes(`goal=${Buffer.byteLength(goal)} of ${Buffer.byteLength(goal)} bytes`));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify(calls === 1 ? {} : { action_type: 'wait',
        target_id: null, x: null, y: null, value: null,
        thought: 'The public details become observable', effect_dependency: 'independent' }) }, done: true }));
    } catch (error) { failures.push(error.message); res.statusCode = 500; res.end('fixture assertion failed'); }
  });
});
const client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env,
  OYVYO_USER_DATA_DIR: data, OYVYO_MODELS_DIR: path.join(data, 'uninstalled-models') } });
(async () => {
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    await client.start();
    const scope = { profileId: 'objective-fixture', tabId: 'objective-tab' };
    const planner = { provider: 'ollama', endpoint: `http://127.0.0.1:${server.address().port}`, model: 'synthetic-objective' };
    const observe = id => client.observeTask(id, { ...scope, generation: 1, url: 'https://public.invalid/',
      title: 'Synthetic public details', pageText: 'Public details are being prepared.', fields: [], nodes: [] });
    const oversized = `${'Retain the complete task. '.repeat(350)}FINAL: never submit.`;
    const blockedId = 'oversized-objective';
    await client.startTask(blockedId, oversized, false, scope.profileId, scope.tabId, 'direct_local_action', 20, []);
    await observe(blockedId);
    const blocked = await client.nextTaskAction(blockedId, scope, planner);
    assert.equal(blocked.kind, 'suspended');
    assert.equal(blocked.state.suspension_reason, 'resource_unavailable');
    assert.equal(blocked.state.step_count, 0);
    assert.equal(calls, 0);
    assert.equal((await client.getTaskState(blockedId)).status, 'Suspended');
    await client.cancelTask(blockedId);
    const id = 'whole-objective';
    assert.ok(Buffer.byteLength(goal) > 1400);
    await client.startTask(id, goal, false, scope.profileId, scope.tabId, 'direct_local_action', 20, []);
    await observe(id);
    const planned = await client.nextTaskAction(id, scope, planner);
    assert.equal(planned.kind, 'action');
    assert.equal(planned.action.actionType, 'wait');
    assert.equal(calls, 2);
    assert.deepEqual(failures, []);
    assert.equal((await client.getTaskState(id)).step_count, 1);
    await client.cancelTask(id);
    const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    const result = { passed: true, nativeSdkRust: true, syntheticProvider: true, realModelQuality: false,
      browserActionExecuted: false, cases: ['oversized-suspends-without-provider', 'whole-utf8-goal-received-by-loopback-including-repair'],
      providerCalls: calls, objectiveBytes: Buffer.byteLength(goal), sidecarSha256: sha(binary),
      scriptSha256: sha(__filename), sdkSha256: sha(path.join(__dirname, '../../dist/core/rust_sidecar_client.js')) };
    fs.writeFileSync(path.join(reportDir, 'results.json'), JSON.stringify(result, null, 2));
    console.log(JSON.stringify(result));
  } finally {
    await client.stop(1500);
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
