/* Native protocol proof only. Planner/evidence/execution receipts are synthetic; no browser actions. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { browserToolCommandDigest } = require('../../dist/tools/browser_task_contracts');
const binary = process.env.OYVYO_SIDECAR_PATH;
assert.ok(binary && fs.existsSync(binary), 'Set OYVYO_SIDECAR_PATH to the exact candidate');
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-contract-roundtrip-'));
const operations = new Map();
let plannerCalls = 0;
const server = http.createServer((request, response) => {
  let body = '';
  request.on('data', chunk => { body += chunk; });
  request.on('end', () => {
    try {
      assert.equal(request.url, '/api/chat');
      const input = JSON.parse(body), prompt = input.messages.at(-1).content;
      let output;
      if (prompt.startsWith('ASSISTANCE ELIGIBILITY REVIEW.')) {
        const context = JSON.parse(prompt.split('\nDATA: ')[1]);
        output = { schema_version: 1, task_id: context.task_id, profile_id: context.profile_id, tab_id: context.tab_id,
          objective_revision: context.objective_revision, generation: context.generation,
          observation_fingerprint: context.observation_fingerprint, verdict: 'human_only', dependency: 'human_decision',
          quote: 'Escolha sua preferência de entrega', question: {"ask": "Qual opção de entrega você prefere?", "reason": "As duas opções estão disponíveis.", "next_step": "Com a escolha, vou preparar a entrega."}, next_action: null,
          explanation: 'Synthetic protocol fixture establishes a user preference dependency.' };
      } else if (input.model === 'contract-tab-create') output = { action_type: 'native_tool', target_id: null, x: null, y: null, value: JSON.stringify({ tool: 'tab_create', url: 'https://contract.invalid/new' }), thought: 'Requested new destination tab exists and becomes active', effect_dependency: 'independent' };
      else if (input.model === 'contract-tab-self-close') output = { action_type: 'native_tool', target_id: null, x: null, y: null, value: JSON.stringify({ tool: 'tab_close', tab_id: 'contract-tab' }), thought: 'This tab is absent from native inventory while the task continues in the survivor', effect_dependency: 'independent' };
      else if (input.model === 'contract-tab-activate') output = { action_type: 'native_tool', target_id: null, x: null, y: null,
        value: JSON.stringify({ tool: 'tab_activate', tab_id: 'contract-destination' }), thought: 'Requested destination tab becomes active', effect_dependency: 'independent' };
      else if (input.model === 'contract-native') output = { action_type: 'native_tool', target_id: null, x: null, y: null,
        value: JSON.stringify({ tool: 'zoom_set', factor: 1.25 }), thought: 'Requested page magnification becomes observable', effect_dependency: 'independent' };
      else if (input.model === 'contract-help') output = {
        action_type: 'request_help', target_id: null, x: null, y: null, value: 'Preciso da preferência de entrega do usuário.',
        thought: 'Uma decisão pessoal ainda não foi fornecida.', effect_dependency: 'independent',
      };
      else output = { action_type: 'click', target_id: 1, x: null, y: null, value: null,
        thought: 'The order confirmation becomes visible after submitting this request.', effect_dependency: 'independent' };
      plannerCalls++;
      response.setHeader('content-type', 'application/json');
      response.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify(output) }, done: true }));
    } catch (error) { response.statusCode = 500; response.end(String(error)); }
  });
});
const client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: data } });
const request = client.request.bind(client);
client.request = async (operation, ...args) => {
  const result = await request(operation, ...args);
  if (operation.startsWith('agent_')) {
    if (!operations.has(operation)) operations.set(operation, new Set());
    operations.get(operation).add(result.type);
  }
  return result;
};
const scope = { profileId: 'contract-profile', tabId: 'contract-tab' };
const observation = (generation, pageText, nodes = []) => ({ ...scope, generation, url: 'https://contract.invalid/', title: 'Synthetic contract', pageText, fields: [], nodes });
const node = { targetId: 1, nodeId: 'contract-node-1', role: 'button', name: 'Comprar e confirmar pagamento', isActionable: true,
  boundingBox: { x: 1, y: 1, width: 100, height: 30, centerX: 51, centerY: 16 } };
(async () => {
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const planner = { provider: 'ollama', endpoint: `http://127.0.0.1:${server.address().port}`, model: 'contract-action' };
    assert.equal((await client.start()).state, 'ready');
    const caps = await client.resolveModelCapabilities('embedded', 'qwen2.5-0.5b', scope.profileId);
    assert.equal(caps.visual_reasoning, false);
    assert.equal(caps.processing, 'local');
    const id = 'contract-main';
    assert.equal((await client.startTask(id, 'Comprar e confirmar pagamento', false, scope.profileId, scope.tabId, 'direct_local_action', 1, [], undefined, 'contract-window')).state.status, 'Planning');
    assert.equal((await client.getTaskState(id)).task_id, id);
    const checkpoint = await client.writeTaskCheckpoint(id, { kind: 'private', profile_id: scope.profileId, partition: 'private:contract' }, value => ({ text: value, needs_user_input: false }), { isCurrent: () => true });
    assert.equal(checkpoint.phase, 'committed'); assert.equal(checkpoint.revision, 1);
    assert.equal((await client.getTaskState(id)).step_count, 0);
    const reconciliation = await client.request('agent_reconcile_planning_request', {
      task_id: id, profile_id: scope.profileId, tab_id: scope.tabId, objective_revision: 1,
      planning_request_id: 'never-dispatched-contract', response_delivered: false, dispatched: false,
    });
    assert.equal(reconciliation.payload.disposition, 'no_proposal');
    await client.setTaskStrategy(id, 'Inspect the current confirmation control');
    assert.equal((await client.pauseTask(id, 'Synthetic intervention')).status, 'Paused');
    assert.equal((await client.recordTaskIntervention(id, 'unknown', 'unchanged')).status, 'Paused');
    const revision = await client.updateTaskObjective(id, 'Comprar e confirmar pagamento e verificar o recibo');
    assert.equal(revision.objectiveRevision, 2);
    const before = await client.observeTask(id, observation(1, 'Comprar e confirmar pagamento', [node]));
    const toolReview = await client.reviewBrowserTool({ schema_version: 1, scope: { task_id: id, profile_id: scope.profileId,
      tab_id: scope.tabId, window_id: 'contract-window', objective_revision: 2, generation: 1, observation_fingerprint: before.observationFingerprint },
      command: { tool: 'zoom_set', factor: 1 } }, ['zoom_set'], []);
    assert.equal(toolReview.execution_authorized, false);
    assert.equal(toolReview.permission, 'allow');
    // Match the production capture boundary after objective/observation changes.
    // The pre-inference reservation must not reuse a checkpoint of revision 1.
    const planningCheckpoint = await client.writeTaskCheckpoint(id, { kind: 'private', profile_id: scope.profileId, partition: 'private:contract' }, value => ({ text: value, needs_user_input: false }), { isCurrent: () => true });
    const planned = await client.nextTaskAction(id, scope, planner);
    assert.equal(planned.kind, 'action');
    assert.equal(planned.permission, 'ask');
    const pendingCheckpoint = await client.writeTaskCheckpoint(id, { kind: 'private', profile_id: scope.profileId, partition: 'private:contract' }, value => ({ text: value, needs_user_input: false }), { isCurrent: () => true });
    assert.ok(pendingCheckpoint.revision > planningCheckpoint.revision + 1);
    assert.equal((await client.resolveTaskActionPermission(id, 1, planned.action.actionId, true)).status, 'Executing');
    const executingCheckpoint = await client.writeTaskCheckpoint(id, { kind: 'private', profile_id: scope.profileId, partition: 'private:contract' }, value => ({ text: value, needs_user_input: false }), { isCurrent: () => true });
    assert.equal(executingCheckpoint.revision, pendingCheckpoint.revision + 1); assert.equal((await client.getTaskState(id)).step_count, 1);
    assert.equal((await client.recordTaskActionResult(id, 1, planned.action, 'Synthetic receipt; no browser command executed', 'https://contract.invalid/', true, 'succeeded')).status, 'Planning');
    const after = await client.observeTask(id, observation(2, 'Pedido confirmado. Recibo disponível.'));
    const evidence = [ { generation: 1, source: 'page_observation', fingerprint: before.observationFingerprint },
      { generation: 2, source: 'page_observation', fingerprint: after.observationFingerprint } ];
    const effect = { taskId: id, objectiveRevision: 2, actionId: planned.action.actionId, beforeGeneration: 1, afterGeneration: 2,
      effect: 'confirmed', impact: 'nonblocking', evidence, assessor: 'local_reasoning' };
    assert.equal((await client.assessTaskEffect(effect)).status, 'Planning');
    const recovery = client.getTaskRecoveryContext(id);
    await assert.rejects(client.assessTaskEffect(effect));
    assert.deepEqual(client.getTaskRecoveryContext(id), recovery);
    const completion = { taskId: id, objectiveRevision: 2, generation: 2, observationFingerprint: after.observationFingerprint,
      evidence: [evidence[1]], assessor: 'local_reasoning', completed: false, status: 'pending', explanation: 'Synthetic remaining receipt inspection.',
      nextRequirement: { kind: 'action', missing_delivery: 'Receipt inspection', next_step: 'Inspect current receipt details' } };
    assert.equal((await client.assessTaskCompletion(completion)).status, 'pending');
    assert.equal((await client.nextTaskAction(id, scope, planner)).kind, 'suspended');
    assert.equal((await client.resumeTask(id, scope, 2)).state.status, 'Planning');
    assert.equal((await client.assessTaskCompletion({ ...completion, completed: true, status: 'complete', nextRequirement: undefined,
      quote: 'Pedido confirmado. Recibo disponível.', explanation: 'Synthetic current receipt quote is present.' })).state.status, 'Completed');
    await assert.rejects(client.startTask(id, 'Other scope', false, 'foreign-profile', 'foreign-tab'));
    assert.equal((await client.getTaskState(id)).status, 'Completed');
    const discard = 'contract-discard';
    await client.startTask(discard, 'Comprar e confirmar pagamento', false, scope.profileId, scope.tabId, 'direct_local_action');
    await client.observeTask(discard, observation(1, 'Comprar e confirmar pagamento', [node]));
    const proposal = await client.nextTaskAction(discard, scope, planner);
    assert.equal(proposal.kind, 'action');
    assert.equal((await client.discardTaskAction(discard, 1, proposal.action.actionId, 'Synthetic nondispatch')).status, 'Planning');
    await assert.rejects(client.request('agent_set_strategy', { task_id: discard, strategy: 'Inspect', permission: 'allow' }));
    assert.equal((await client.cancelTask(discard)).status, 'Cancelled');
    const help = 'contract-help';
    await client.startTask(help, 'Escolha a entrega conforme preferência pessoal', false, scope.profileId, scope.tabId, 'direct_local_action');
    await client.observeTask(help, observation(1, 'Escolha sua preferência de entrega'));
    const dependency = await client.nextTaskAction(help, scope, { ...planner, model: 'contract-help' });
    assert.equal(dependency.kind, 'help');
    assert.equal((await client.requestTaskHelp(help, dependency.message)).state.status, 'WaitingForHelp');
    assert.equal((await client.cancelTask(help)).status, 'Cancelled');
    const nativeId = 'contract-native';
    await client.startTask(nativeId, 'Inspect page magnification', false, scope.profileId, scope.tabId, 'direct_local_action', 40, [], undefined, 'contract-window');
    const nativeObservation = await client.observeTask(nativeId, observation(1, 'Public fixture'));
    const nativeContext = { scope: { task_id: nativeId, profile_id: scope.profileId, tab_id: scope.tabId, window_id: 'contract-window', objective_revision: 1, generation: 1,
      observation_fingerprint: nativeObservation.observationFingerprint }, available_tools: ['zoom_set'], scoped_tabs: [scope.tabId] };
    const nativeDecision = await client.nextTaskAction(nativeId, scope, { ...planner, model: 'contract-native' }, 5000, undefined, undefined, nativeContext);
    assert.equal(nativeDecision.kind, 'action');
    assert.equal((await client.beginNativeToolAction(nativeContext, nativeDecision.action)).dispatch_authorized, true);
    await assert.rejects(client.beginNativeToolAction(nativeContext, nativeDecision.action));
    await client.cancelTask(nativeId);
    for (const mode of ['activation', 'creation', 'self-close']) {
    const creation = mode === 'creation', selfClose = mode === 'self-close';
    const transitionId = creation ? 'contract-tab-creation' : selfClose ? 'contract-tab-self-close' : 'contract-tab-transition';
    await client.startTask(transitionId, creation ? 'Create https://contract.invalid/new in a new tab' : selfClose ? 'Close this tab and continue in the surviving tab' : 'Activate the requested tab', false, scope.profileId, scope.tabId, 'direct_local_action', 40, [], undefined, 'contract-window');
    const beforeTab = await client.observeTask(transitionId, observation(1, 'Public source'));
    const tabContext = { scope: { task_id: transitionId, profile_id: scope.profileId, tab_id: scope.tabId, window_id: 'contract-window', objective_revision: 1, generation: 1,
      observation_fingerprint: beforeTab.observationFingerprint }, available_tools: [creation ? 'tab_create' : selfClose ? 'tab_close' : 'tab_activate'], scoped_tabs: [selfClose ? scope.tabId : 'contract-destination'] };
    const activate = await client.nextTaskAction(transitionId, scope, { ...planner, model: creation ? 'contract-tab-create' : selfClose ? 'contract-tab-self-close' : 'contract-tab-activate' }, 5000, undefined, undefined, tabContext);
    assert.equal(activate.kind, 'action');
    const packet = { schema_version: 1, before: tabContext.scope, action_id: activate.action.actionId,
      command_sha256: browserToolCommandDigest(creation ? { tool: 'tab_create', url: 'https://contract.invalid/new' } : selfClose ? { tool: 'tab_close', tab_id: scope.tabId } : { tool: 'tab_activate', tab_id: 'contract-destination' }),
      state: creation ? { kind: 'tab_creation', previous_tab_ids: [scope.tabId], tab_ids: [scope.tabId, 'contract-destination'], active_tab_id: 'contract-destination', created_tab_id: 'contract-destination' } : selfClose ? { kind: 'tab_close_handover', tab_ids: [scope.tabId, 'contract-destination'], active_tab_id: 'contract-destination', closing_tab_id: scope.tabId } : { kind: 'tabs', tab_ids: [scope.tabId, 'contract-destination'], active_tab_id: 'contract-destination' } };
    await assert.rejects(client.transitionTaskTab(activate.action, packet));
    await client.resolveTaskActionPermission(transitionId, 1, activate.action.actionId, true);
    await client.beginNativeToolAction(tabContext, activate.action);
    let receipt;
    if (selfClose) {
      const executing = await client.getTaskState(transitionId);
      receipt = await client.transitionTaskTab(activate.action, packet);
      const transferred = await client.getTaskState(transitionId);
      assert.equal(transferred.status, 'Executing'); assert.equal(transferred.step_count, executing.step_count);
      await assert.rejects(client.nextTaskAction(transitionId, { ...scope, tabId: 'contract-destination' }, planner));
    } else await assert.rejects(client.transitionTaskTab(activate.action, packet));
    await client.recordTaskActionResult(transitionId, 1, activate.action, 'Synthetic tab outcome; no browser effect', 'https://contract.invalid/', false, 'dispatched');
    const stateBefore = await client.getTaskState(transitionId);
    if (!selfClose) receipt = await client.transitionTaskTab(activate.action, packet);
    assert.equal(receipt.tab_id, 'contract-destination');
    assert.equal((await client.getTaskState(transitionId)).step_count, stateBefore.step_count);
    await assert.rejects(client.transitionTaskTab(activate.action, packet));
    await assert.rejects(client.observeTask(transitionId, observation(2, 'Old source')));
    const afterPacket = selfClose ? { ...packet, state: { kind: 'tab_self_close', tab_ids: ['contract-destination'], active_tab_id: 'contract-destination', closing_tab_id: scope.tabId } } : packet;
    const destinationObservation = await client.observeTask(transitionId, { ...observation(2, 'Current destination'), tabId: 'contract-destination', nativeTool: afterPacket });
    const blocked = await client.request('agent_next_action', { task_id: transitionId });
    assert.equal(blocked.type, 'agent_rejected'); assert.equal(blocked.payload.code, 'effect_assessment_required');
    const nativeFingerprint = require('../../dist/tools/native_tool_observation').nativeToolObservationDigest(afterPacket);
    await client.assessTaskEffect({ taskId: transitionId, objectiveRevision: 1, actionId: activate.action.actionId, beforeGeneration: 1, afterGeneration: 2,
      effect: 'confirmed', impact: 'nonblocking', assessor: 'local_reasoning', uncertainty: null,
      evidence: [{ generation: 1, source: 'page_observation', fingerprint: beforeTab.observationFingerprint },
        { generation: 2, source: 'page_observation', fingerprint: destinationObservation.observationFingerprint },
        { generation: 2, source: 'native_tool_observation', fingerprint: nativeFingerprint }] });
    assert.equal((await client.assessTaskCompletion({ taskId: transitionId, objectiveRevision: 1, generation: 2, observationFingerprint: destinationObservation.observationFingerprint,
      completed: true, status: 'complete', assessor: 'local_reasoning', quote: null, explanation: 'Synthetic native inventory confirms requested destination is active',
      evidence: [{ generation: 2, source: 'page_observation', fingerprint: destinationObservation.observationFingerprint },
        { generation: 2, source: 'native_tool_observation', fingerprint: nativeFingerprint }] })).state.status, 'Completed');
    await client.cancelTask(transitionId);
    }
    for (const mode of ['complete','pending','uncertain','uncertain-closed']) {
      const closed=mode!=='uncertain',effectConfirmed=['complete','pending'].includes(mode);
      const terminalId = `contract-terminal-${mode}`;
      await client.startTask(terminalId, 'Close this last window', false, scope.profileId, scope.tabId, 'direct_local_action', 40, [], undefined, 'contract-window');
      const observed = await client.observeTask(terminalId, observation(1, 'Public source'));
      const context = { scope: { task_id: terminalId, profile_id: scope.profileId, tab_id: scope.tabId, window_id: 'contract-window', objective_revision: 1, generation: 1,
        observation_fingerprint: observed.observationFingerprint }, available_tools: ['tab_close'], scoped_tabs: [scope.tabId] };
      const decision = await client.nextTaskAction(terminalId, scope, { ...planner, model: 'contract-tab-self-close' }, 5000, undefined, undefined, context);
      assert.equal(decision.kind, 'action');
      const prepared = { schema_version: 1, before: context.scope, action_id: decision.action.actionId,
        command_sha256: browserToolCommandDigest({ tool: 'tab_close', tab_id: scope.tabId }), state: { kind: 'window_close_prepared', tab_ids: [scope.tabId], active_tab_id: scope.tabId } };
      await assert.rejects(client.recordTerminalWindowClose(decision.action, prepared));
      await client.resolveTaskActionPermission(terminalId, 1, decision.action.actionId, true);
      await assert.rejects(client.recordTerminalWindowClose(decision.action, prepared));
      await client.beginNativeToolAction(context, decision.action);
      const state = await client.getTaskState(terminalId);
      const first = await client.recordTerminalWindowClose(decision.action, prepared);
      assert.equal(first.stage, 'prepared'); assert.equal(first.closed, false);
      assert.deepEqual(await client.recordTerminalWindowClose(decision.action, prepared), first);
      // The reserved native transaction blocks all ordinary page/mutation/recovery routes.
      for (const [operation, payload] of [
        ['agent_observe', { task_id: terminalId, profile_id: scope.profileId, tab_id: scope.tabId, generation: 2, url: 'https://contract.invalid/', title: 'Stale source', page_text: 'Old page must be rejected', fields: [], nodes: [] }],
        ['agent_set_strategy', { task_id: terminalId, strategy: 'continue from stale page' }],
        ['agent_resume', { task_id: terminalId, profile_id: scope.profileId, tab_id: scope.tabId, additional_steps: 1 }],
        ['agent_next_action', { task_id: terminalId }],
        ['agent_update_objective', { task_id: terminalId, objective: 'Try to reuse closed browser scope' }],
        ['agent_pause', { task_id: terminalId, reason: 'Try to bypass terminal reconciliation' }],
        ['agent_intervention', { task_id: terminalId, source: 'human', effect: 'changed' }],
        ['agent_discard_action', { task_id: terminalId, generation: 1, action_id: decision.action.actionId, reason: 'Try to erase an uncertain close' }],
        ['agent_permission_resolve', { task_id: terminalId, generation: 1, action_id: decision.action.actionId, approved: true, reason: null }],
      ]) { const result = await client.request(operation, payload); assert.equal(result.type, 'agent_rejected'); assert.equal(result.payload.code, 'terminal_window_reconciliation_required'); }
      const after = { ...prepared, state: { kind: 'window_close_observed', tab_ids: closed ? [] : [scope.tabId], active_tab_id: closed ? null : scope.tabId, window_destroyed: closed, closing_tab_destroyed: closed } };
      const receipt = await client.recordTerminalWindowClose(decision.action, after);
      assert.equal(receipt.closed, closed); assert.equal(receipt.stage, 'observed'); assert.equal(receipt.state.status, 'Executing');
      assert.equal(receipt.state.step_count, state.step_count);
      assert.deepEqual(await client.recordTerminalWindowClose(decision.action, after), receipt);
      const altered = structuredClone(after); altered.state = { kind: 'window_close_observed', tab_ids: [], active_tab_id: null, window_destroyed: !closed, closing_tab_destroyed: true };
      await assert.rejects(client.recordTerminalWindowClose(decision.action, altered));
      await assert.rejects(client.recordTerminalWindowClose(decision.action, prepared));
      await assert.rejects(client.recordTaskActionResult(terminalId, 1, decision.action, 'Terminal outcome must use its own reconciliation', '', closed, closed ? 'succeeded' : 'unknown'));
      const effect = {kind:'effect',assessor:'local_reasoning',effect:effectConfirmed?'confirmed':'uncertain',impact:effectConfirmed?'nonblocking':'uncertain',uncertainty:effectConfirmed?null:'causal_attribution'};
      const assessed=await client.assessTerminalWindowClose(decision.action,after,effect);assert.equal(assessed.operational_status,closed?'succeeded':'unknown');assert.equal(assessed.state.step_count,state.step_count);assert.equal(assessed.state.active_url,'');
      assert.deepEqual(await client.assessTerminalWindowClose(decision.action,after,effect),assessed);
      await assert.rejects(client.recordTerminalWindowClose(decision.action,after));
      if(!effectConfirmed)await assert.rejects(client.assessTerminalWindowClose(decision.action,after,{kind:'goal',assessor:'local_reasoning',status:'complete',next_requirement:null}));
      const goal={kind:'goal',assessor:'local_reasoning',status:mode==='complete'?'complete':mode==='pending'?'pending':'uncertain',next_requirement:mode==='pending'?{kind:'action',missing_delivery:'Requested response remains absent',next_step:'Produce the requested response from observed sources'}:null};
      const completed=await client.assessTerminalWindowClose(decision.action,after,goal);assert.equal(completed.state.status,mode==='complete'?'Completed':'Suspended');assert.equal(completed.state.step_count,state.step_count);
      if(mode!=='complete')assert.equal(completed.state.suspension_reason,'native_scope_reconciliation');
      assert.deepEqual(await client.assessTerminalWindowClose(decision.action,after,goal),completed);
      await assert.rejects(client.assessTerminalWindowClose(decision.action,after,effect));
      const continuation = { schema_version: 1, before: context.scope, action_id: decision.action.actionId,
        command_sha256: prepared.command_sha256, evidence_sha256: receipt.evidence_sha256,
        target: { profile_id: scope.profileId, tab_id: 'terminal-destination', window_id: 'terminal-new-window' } };
      const budgets = client.getTaskRecoveryContext(terminalId);
      if (mode === 'complete') await assert.rejects(client.continueTerminalTask(continuation));
      else {
        const bound = await client.continueTerminalTask(continuation);
        assert.equal(bound.state.status, 'Planning'); assert.equal(bound.binding.awaiting_observation, true);
        assert.equal(bound.binding.action_budget_used, budgets.action_budget_used); assert.equal(bound.binding.action_budget_limit, budgets.action_budget_limit);
        assert.deepEqual(await client.continueTerminalTask(continuation), bound);
        await assert.rejects(client.nextTaskAction(terminalId, { profileId: scope.profileId, tabId: 'terminal-destination' }, planner));
        await assert.rejects(client.observeTask(terminalId, observation(2, 'Retired old tab')));
        const destination = { ...observation(2, 'Fresh continuation source'), tabId: 'terminal-destination' };
        await assert.rejects(client.observeTask(terminalId, { ...destination, generation: 1 }));
        assert.equal((await client.observeTask(terminalId, destination)).generation, 2);
        await assert.rejects(client.continueTerminalTask(continuation));
        assert.equal(client.getTaskRecoveryContext(terminalId).action_budget_used, budgets.action_budget_used);
        assert.equal(client.getTaskRecoveryContext(terminalId).action_budget_limit, budgets.action_budget_limit);
      }
      await client.cancelTask(terminalId);
      await assert.rejects(client.assessTerminalWindowClose(decision.action,after,goal));
      await assert.rejects(client.recordTerminalWindowClose(decision.action, after));
    }
    // New admission operation is exercised after an actual native restart.
    const recoveredProfile='recovery-contract-profile', recoveredId='recovery-contract';
    const recoveredStorage={kind:'normal',profile_id:recoveredProfile};
    fs.mkdirSync(path.join(data,'profiles',recoveredProfile),{recursive:true});
    await client.startTask(recoveredId,'Inspect public recovery result',false,recoveredProfile,'old-recovery-tab','direct_local_action',40,[],undefined,'old-recovery-window',recoveredStorage);
    await client.observeTask(recoveredId,{...observation(1,'Open public panel'),profileId:recoveredProfile,tabId:'old-recovery-tab',nodes:[{...node,name:'Open public panel'}]});
    const recoveryPlanned=await client.nextTaskAction(recoveredId,{profileId:recoveredProfile,tabId:'old-recovery-tab'},planner);assert.equal(recoveryPlanned.kind,'action');
    if(recoveryPlanned.permission==='ask')await client.resolveTaskActionPermission(recoveredId,1,recoveryPlanned.action.actionId,true);
    await client.writeTaskCheckpoint(recoveredId,recoveredStorage,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
    await client.stop(1500);assert.equal((await client.start()).state,'ready');
    const recoveryEntry=(await client.listOperationalRecovery(recoveredProfile)).entries[0];
    const admission=await client.admitOperationalRecovery(recoveredProfile,recoveryEntry,{profile_id:recoveredProfile,tab_id:'fresh-recovery-tab',window_id:'fresh-recovery-window'});
    assert.equal(admission.claimed_revision,recoveryEntry.revision+1);assert.equal((await client.getTaskState(recoveredId)).status,'Suspended');
    const recoveredObservation=await client.observeRecoveredTask(recoveredId,'fresh-recovery-window',{profileId:recoveredProfile,tabId:'fresh-recovery-tab',generation:admission.observation_floor+1,url:'https://contract.invalid/recovered',title:'Public',pageText:'Fresh recovery source',fields:[],nodes:[]});
    assert.equal(recoveredObservation.generation,admission.observation_floor+1);assert.equal((await client.getTaskState(recoveredId)).status,'Suspended');
    const historical=await client.getRecoveryAssessmentContext(recoveredId,'fresh-recovery-window');assert.equal(historical.historical_before_available,false);assert.equal(historical.awaiting_historical_effect,true);
    const e=historical.historical_expectation;assert.ok(e);
    const historicalEffect=await client.assessRecoveredTaskEffect(historical,{taskId:recoveredId,objectiveRevision:recoveryEntry.objective_revision,actionId:e.action_id,beforeGeneration:e.observation_generation,afterGeneration:recoveredObservation.generation,
      effect:'uncertain',impact:'requires_adaptation',evidence:[{generation:e.observation_generation,source:'page_observation',fingerprint:e.observation_fingerprint},{generation:recoveredObservation.generation,source:'page_observation',fingerprint:recoveredObservation.observationFingerprint}],
      assessor:'local_reasoning',uncertainty:'Declared fixture; original before-content is unavailable'});assert.equal(historicalEffect.state.status,'Suspended');
    const recoveredGoal=await client.assessRecoveredTaskGoal('fresh-recovery-window',{taskId:recoveredId,objectiveRevision:recoveryEntry.objective_revision,generation:recoveredObservation.generation,
      observationFingerprint:recoveredObservation.observationFingerprint,completed:false,status:'pending',assessor:'local_reasoning',evidence:[{generation:recoveredObservation.generation,source:'page_observation',fingerprint:recoveredObservation.observationFingerprint}],
      nextRequirement:{kind:'observation',missing_delivery:'Historical effect remains unverified',next_step:'Acquire independent current evidence'},explanation:'Declared contract fixture; no execution release'});
    assert.equal(recoveredGoal.state.status,'Suspended');assert.equal(recoveredGoal.status,'pending');
    const recoveryFinalized=await client.finalizeOperationalRecovery(recoveredId,'fresh-recovery-window',recoveredGoal,historicalEffect.assessmentSha256,text=>({text,needs_user_input:false}),{isCurrent:()=>true});
    assert.equal(recoveryFinalized.state.status,'Planning');assert.equal(recoveryFinalized.state.step_count,recoveryEntry.budget.action_used);
    await client.cancelTask(recoveredId);
    const releaseProfile='release-profile',releaseId='release-contract',releaseStorage={kind:'normal',profile_id:releaseProfile};fs.mkdirSync(path.join(data,'profiles',releaseProfile),{recursive:true});
    await client.startTask(releaseId,'Inspect public results',false,releaseProfile,'old-release-tab','direct_local_action',40,[],undefined,'old-release-window',releaseStorage);
    await client.writeTaskCheckpoint(releaseId,releaseStorage,text=>({text,needs_user_input:false}),{isCurrent:()=>true});await client.stop(1500);assert.equal((await client.start()).state,'ready');
    const releaseEntry=(await client.listOperationalRecovery(releaseProfile)).entries[0];const releaseAdmission=await client.admitOperationalRecovery(releaseProfile,releaseEntry,{profile_id:releaseProfile,tab_id:'release-tab',window_id:'release-window'});
    await client.releaseOperationalRecovery(releaseAdmission);assert.equal(await client.getTaskState(releaseId),null);assert.equal((await client.listOperationalRecovery(releaseProfile)).entries[0].active_owner,false);
    assert.equal(operations.size, 24);
    for (const [operation, replies] of operations) assert.ok([...replies].some(type => type !== 'agent_rejected'), operation);
    console.log(JSON.stringify({ proof: 'native-sdk-contract-roundtrip', operations: Object.fromEntries([...operations].map(([op, replies]) => [op, [...replies]])),
      plannerCalls, operationalCheckpoint: { initialPlanningCommitted: true, waitingApprovalCommitted: true, executingCommitted: true, pendingActionAndBudgetsPreserved: true, defaultRuntimeHooks: false, actualRestore: false }, terminalWindow: { preparationAndObservedRecorded: true, closedAndUnclosedDistinguished: true, exactRetriesOnly: true, pendingActionPreserved: true, ordinaryOperationsBlocked: true, actualBrowserWindowClose: false, effectAndGoalUnassessed: false, operationalResultConsumedOnce: true, pendingAndUncertainSuspend: true, noAfterPage: true, explicitContinuation: true, freshObservationRequired: true, continuationBudgetPreserved: true, actualHostContinuation: false }, tabTransition: { sameTask: true, replayRejected: true, oldTabRejected: true, newObservationAccepted: true, effectBarrierPreserved: true, actualBrowserActivation: false }, tabCreation: { sameTask: true, exactlyOneNewIdentity: true, effectBarrierPreserved: true, actualBrowserCreation: false }, tabSelfClose: { sameTask: true, handoverBeforeResult: true, pendingActionBarrierPreserved: true, effectBarrierPreserved: true, actualBrowserSelfClose: false }, capabilityProvider: caps.provider, execution: 'synthetic receipts; no browser executor', qualityAcceptance: 'not-attested' }));
  } finally {
    await client.stop(1500);
    await new Promise(resolve => server.close(resolve));
    fs.rmSync(data, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
