/* Native administrative contract proof. Existing SDK prepares fixtures; raw
 * administrative requests deliberately do not attest SDK ownership cleanup or
 * host/chat integration. Assessments/pages are fixtures; no model or browser. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = process.env.OYVYO_SIDECAR_PATH;
assert.ok(binary && fs.existsSync(binary), 'Set OYVYO_SIDECAR_PATH');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-abandonment-'));
const file = path.join(root, 'profiles/profile/agent-operational.sqlite3');
const storage = { kind: 'normal', profile_id: 'profile' };
const target = { profile_id: 'profile', tab_id: 'fresh-tab', window_id: 'fresh-window' };
let client;
const read = () => JSON.parse(execFileSync('python3', ['-c', `import sqlite3,json,hashlib,sys
from urllib.parse import quote
c=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)
r=c.execute('select revision,payload,checksum from checkpoints where task_id=?',('recover',)).fetchone()
assert hashlib.sha256(r[1].encode()).hexdigest()==r[2]
print(json.dumps({'revision':r[0],'payload':json.loads(r[1]),'sha256':r[2]}))`, file], { encoding: 'utf8' }));
const open = async () => {
  client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
  assert.equal((await client.start()).state, 'ready');
};
const source = entry => ({ profile_id: 'profile', objective_revision: entry.objective_revision, revision: entry.revision,
  record_sha256: entry.record_sha256, target, cloud_enabled: false, decision: 'recover',
  expected_budget: entry.budget, expected_stage: entry.stage, expected_missing_input: entry.needs_user_input });
const entry = async () => (await client.listOperationalRecovery('profile')).entries.find(e => e.task_id === 'recover');
// Keep this native-only probe independent of the new SDK attempt gate. The
// current integrated proof is verify_recovery_attempt_cleanup.cjs.
const abandon = admission => new Promise((resolve,reject)=>{
  const child=client.child,id=`native-admin-${crypto.randomUUID()}`;let buffer='';
  const finish=(error,receipt)=>{clearTimeout(timer);child.stdout.off('data',receive);error?reject(error):resolve(receipt);};
  const receive=chunk=>{buffer+=chunk.toString();let n;while((n=buffer.indexOf('\n'))>=0){const line=buffer.slice(0,n);buffer=buffer.slice(n+1);const e=JSON.parse(line);if(e.request_id!==id)continue;
    if(e.error||e.response?.type!=='operational_recovery_abandoned'){finish(new Error(e.error?.code??e.response?.payload?.code??'invalid native admin reply'));return;}
    assert.ok(e.task_acknowledgement==null&&e.recovery_context==null&&!(e.events??[]).length);finish(null,e.response.payload.receipt);return;
  }};
  const timer=setTimeout(()=>finish(new Error('Native admin response missing')),5000);child.stdout.on('data',receive);
  child.stdin.write(JSON.stringify({protocol_version:2,request_id:id,type:'operational_recovery_abandon',payload:{task_id:'recover',admission}})+'\n');
});
(async () => {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    await open();
    await client.startTask('recover', 'Inspect the public result', false, 'profile', 'old-tab', 'direct_local_action', 40, [], undefined, 'old-window', storage);
    await client.observeTask('recover', { profileId: 'profile', tabId: 'old-tab', generation: 5, url: 'https://example.test/', title: 'Public', pageText: 'Public result is pending', fields: [], nodes: [] });
    await client.writeTaskCheckpoint('recover', storage, text => ({ text, needs_user_input: false }), { isCurrent: () => true });
    await client.stop(1500); await open();
    let offered = await entry(); const original = read(), admission = source(offered);
    const absent = await abandon(admission); assert.equal(absent.stage, 'not_admitted'); assert.deepEqual(read(), original);
    // Suppress the admission response only in this harness. The short harness
    // timeout tests lost response reconciliation, not the SDK retry deadline.
    const receive = client.receiveLine.bind(client); let dropped = 0;
    client.receiveLine = line => { if (JSON.parse(line).response?.type === 'agent_recovery_admitted') { dropped++; return; } return receive(line); };
    await assert.rejects(client.request('agent_recovery_admit', { task_id: 'recover', admission }, 300), /timed out/);
    client.receiveLine = receive; assert.equal(dropped, 1);
    const claimed = read(); assert.equal(claimed.revision, original.revision + 1);
    const retired = await abandon(admission); assert.equal(retired.stage, 'admitted'); assert.deepEqual(read(), claimed);
    assert.deepEqual(await abandon(admission), retired); assert.equal((await entry()).active_owner, false);
    await client.stop(1500); await open();
    for (const complete of [false, true]) {
      offered = await entry(); const receipt = await client.admitOperationalRecovery('profile', offered, target);
      const fresh = await client.observeRecoveredTask('recover', 'fresh-window', { profileId: 'profile', tabId: 'fresh-tab', generation: receipt.observation_floor + 1,
        url: 'https://example.test/current', title: 'Public', pageText: 'The public result is visible', fields: [], nodes: [] });
      const goal = await client.assessRecoveredTaskGoal('fresh-window', { taskId: 'recover', objectiveRevision: offered.objective_revision,
        generation: fresh.generation, observationFingerprint: fresh.observationFingerprint, completed: complete, status: complete ? 'complete' : 'pending',
        assessor: 'local_reasoning', evidence: [{ generation: fresh.generation, source: 'page_observation', fingerprint: fresh.observationFingerprint }],
        quote: complete ? 'The public result is visible' : null, explanation: 'Declared independent assessment fixture',
        nextRequirement: complete ? null : { kind: 'observation', missing_delivery: 'Independent public confirmation', next_step: 'Inspect current evidence' } });
      const finalized = await client.finalizeOperationalRecovery('recover', 'fresh-window', goal, null, text => ({ text, needs_user_input: false }), { isCurrent: () => true });
      assert.equal(finalized.state.status, complete ? 'Completed' : 'Planning');
      const before = read(), result = await abandon(receipt.source); assert.equal(result.stage, 'finalized'); assert.deepEqual(read(), before);
      assert.deepEqual(await abandon(receipt.source), result);
      // A fresh explicit admission uses a newer CAS source. Old cleanup must
      // never retire it even while the old administrative receipt is cached.
      await client.stop(1500); await open();
      const next = await client.admitOperationalRecovery('profile', await entry(), target);
      await assert.rejects(abandon(receipt.source), /recovery_abandonment_rejected/);
      assert.equal((await client.getTaskState('recover')).status, 'Suspended');
      assert.equal((await entry()).active_owner, true); await abandon(next.source);
      await client.stop(1500); await open();
    }
    assert.equal((await entry()).active_owner, false);
    console.log(JSON.stringify({ passed: true, candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),
      realNativeStdioAndRestart: true, independentPythonSqliteReadback: true, lostAdmissionReplyReconciledByOriginalSource: true,
      notAdmittedDoesNotClaim: true, untouchedPlanningAndCompletedOwnersRetired: true, journalAndBudgetUnchangedByAbandonment: true,
      exactAdministrativeRetry: true, oldCleanupCannotRetireNewClaim: true, modelInference: false, browserExecution: false,
      sdkAttemptHandleIntegration: false, chatRuntimeIntegration: false, fixtures: ['pages', 'goal assessments', 'suppressed admission response', '300ms harness timeout'] }));
  } finally { if (client) await client.stop(1500); fs.rmSync(root, { recursive: true, force: true }); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
