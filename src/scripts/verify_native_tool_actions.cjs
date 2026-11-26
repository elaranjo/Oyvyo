/* Rust/SDK action-authorization proof. Planner and execution receipts are synthetic;
 * no Electron executor, file, clipboard or browser effect is invoked. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { browserToolPolicy } = require('../../dist/tools/browser_task_contracts');
const vectors = require('../tests/fixtures/browser_native_tools.v1.json').valid;
const binary = process.env.OYVYO_SIDECAR_PATH;
assert.ok(binary && fs.existsSync(binary), 'Set OYVYO_SIDECAR_PATH to the exact candidate');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-actions-'));
let command, calls = 0;
const server = http.createServer((request, response) => {
  let input = ''; request.on('data', chunk => { input += chunk; });
  request.on('end', () => {
    try {
      const body = JSON.parse(input), prompt = body.messages.at(-1).content;
      assert.ok(prompt.includes('HOST NATIVE TOOL CAPABILITIES'));
      assert.ok(body.format.properties.action_type.enum.includes('native_tool'));
      calls++;
      const action = { action_type: 'native_tool', target_id: null, x: null, y: null, value: JSON.stringify(command),
        thought: 'Requested native service result becomes observable', effect_dependency: 'independent' };
      response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify(action) }, done: true }));
    } catch (error) { response.statusCode = 500; response.end('Invalid native fixture request'); }
  });
});
const client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: data } });
(async () => {
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    assert.equal((await client.start()).state, 'ready');
    const scope = { profileId: 'native-profile', tabId: 'tab' };
    const planner = { provider: 'ollama', endpoint: `http://127.0.0.1:${server.address().port}`, model: 'native-fixture' };
    const results = [];
    for (const [index, value] of vectors.entries()) {
      command = value;
      const id = `native-${index}`;
      await client.startTask(id, command.tool === 'tab_create' ? `Open ${command.url}` : 'Use the requested native service', false,
        scope.profileId, scope.tabId, 'direct_local_action', 40, [{ decision: 'allow', reason: 'Generic fixture rule' }], undefined, 'native-window');
      const observed = await client.observeTask(id, { ...scope, generation: 1, url: 'https://example.test/', title: 'Public', pageText: 'Public receipt', fields: [], nodes: [] });
      const context = { scope: { task_id: id, profile_id: scope.profileId, tab_id: scope.tabId, window_id: 'native-window', objective_revision: 1, generation: 1,
        observation_fingerprint: observed.observationFingerprint }, available_tools: [command.tool], scoped_tabs: ['tab'] };
      const beforeCalls = calls;
      const wrong = await client.request('agent_next_action', { task_id: id, native_tools: { ...context, scope: { ...context.scope, window_id: 'foreign' } }, action_planner: planner });
      assert.equal(wrong.type, 'agent_rejected'); assert.equal(calls, beforeCalls);
      assert.equal((await client.getTaskState(id)).step_count, 0);
      const decision = await client.nextTaskAction(id, scope, planner, 5000, undefined, undefined, context);
      assert.equal(decision.kind, 'action'); assert.equal(decision.action.actionType, 'native_tool');
      assert.deepEqual(JSON.parse(decision.action.value), command);
      const policy = browserToolPolicy(command);
      assert.equal(decision.risk, policy.risk); assert.equal(decision.permission, policy.permission);
      if (policy.permission === 'ask') {
        assert.equal((await client.getTaskState(id)).status, 'WaitingApproval');
        await assert.rejects(client.recordTaskActionResult(id, 1, decision.action, 'Synthetic receipt before consent', 'https://example.test/', true, 'succeeded'));
        assert.equal((await client.resolveTaskActionPermission(id, 1, decision.action.actionId, true)).status, 'Executing');
      } else assert.equal((await client.getTaskState(id)).status, 'Executing');
      // This admits one dispatch; the harness still executes no actual tool.
      await client.beginNativeToolAction(context, decision.action);
      await assert.rejects(client.beginNativeToolAction(context, decision.action), /native_tool_dispatch_already_started/);
      const changed = { ...decision.action, value: JSON.stringify({ tool: command.tool === 'zoom_get' ? 'zoom_reset' : 'zoom_get' }) };
      await assert.rejects(client.recordTaskActionResult(id, 1, changed, 'Tampered synthetic receipt', 'https://example.test/', true, 'succeeded'));
      const legacy = await client.request('agent_action_result', { task_id: id, generation: 1,
        action: { action_id: decision.action.actionId, action_type: 'native_tool', target_id: null, x: null, y: null, value: decision.action.value, thought: decision.action.thought, effect_dependency: 'independent' },
        summary: 'Legacy synthetic receipt', url: 'https://example.test/', success: true });
      assert.equal(legacy.type, 'agent_rejected');
      const state = await client.recordTaskActionResult(id, 1, decision.action, 'Synthetic receipt; no tool executed', 'https://example.test/', true, 'succeeded');
      assert.equal(state.status, 'Planning');
      await assert.rejects(client.recordTaskActionResult(id, 1, decision.action, 'Replay', 'https://example.test/', true, 'succeeded'));
      await assert.rejects(client.nextTaskAction(id, scope, planner, 5000, undefined, undefined, context));
      await client.cancelTask(id);
      results.push({ tool: command.tool, policy, staleWindowRejectedBeforeInference: true, authorizationRequired: policy.permission === 'ask',
        singleUseDispatchAdmitted: true, exactReceiptRequired: true, legacyReceiptRejected: true, receiptConsumedOnce: true, effectBarrierPreserved: true });
    }
    const report = { passed: true, proof: 'native-tool-common-queue-authorization', commands: results, plannerCalls: calls,
      hostCapabilitiesAreFixtures: true, providerIsSynthetic: true, executionReceiptsAreSynthetic: true,
      actualToolExecution: false, qualityAcceptance: 'not-attested' };
    if (process.env.OYVYO_NATIVE_ACTION_REPORT) fs.writeFileSync(process.env.OYVYO_NATIVE_ACTION_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } finally { await client.stop(1500); await new Promise(resolve => server.close(resolve)); fs.rmSync(data, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
