/* SDK/Rust/SQLite, malformed planning response then deliberately stalled retry. A SIGKILL occurs
 * after independent disk readback during inference. No model output, browser
 * command or product recovery is exercised by this transport/crash fixture. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = process.env.OYVYO_SIDECAR_PATH;
assert.ok(binary && fs.existsSync(binary));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-planning-progress-'));
const db = path.join(root, 'profiles/profile/agent-operational.sqlite3');
let client, observed, providerRequests = 0; const responses = new Set();
const server = http.createServer((req, res) => {
  let body = ''; req.on('data', c => { body += c; });
  req.on('end', () => { assert.equal(req.url, '/api/chat'); JSON.parse(body); providerRequests++; if (providerRequests === 1) { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({message:{role:'assistant',content:'MODEL_RAW_INVALID_RESPONSE_SENTINEL'},done:true})); return; } responses.add(res); res.on('close', () => responses.delete(res)); observed?.(); });
});
const read = () => JSON.parse(execFileSync('python3', ['-c', "import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select payload,checksum,revision from checkpoints where task_id=?',('active',)).fetchone()\nassert hashlib.sha256(r[0].encode()).hexdigest()==r[1]\nprint(json.dumps({'payload':json.loads(r[0]),'revision':r[2]}))", db], { encoding: 'utf8' }));
const deadline = async promise => { let timer; try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Fixture deadline exceeded')), 5000); })]); } finally { clearTimeout(timer); } };
const make = () => new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
(async () => { try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  fs.mkdirSync(path.dirname(db), { recursive: true });
  client = make(); assert.equal((await client.start()).state, 'ready');
  assert.ok(client.status.capabilities.includes('agent.checkpoint-planning-progress.v1'));
  const storage = { kind: 'normal', profile_id: 'profile' }, scope = { profileId: 'profile', tabId: 'tab' };
  await client.startTask('active', 'Inspect public results', false, 'profile', 'tab', 'direct_local_action', 40, [], undefined, undefined, storage);
  await client.observeTask('active', { ...scope, generation: 1, url: 'https://example.test/', title: 'Public', pageText: 'Inspect public results', fields: [], nodes: [{ targetId: 1, nodeId: 'control', role: 'button', name: 'Inspect results', isActionable: true, boundingBox: { x: 1, y: 1, width: 100, height: 30, centerX: 51, centerY: 16 } }] });
  await client.writeTaskCheckpoint('active', storage, text => ({ text, needs_user_input: false }), { isCurrent: () => true });
  const before = read(); assert.equal(before.payload.state.budget.planning_used, 0);
  const received = new Promise(resolve => { observed = resolve; });
  const pending = client.nextTaskAction('active', scope, { provider: 'ollama', model: 'stalled-fixture', endpoint: `http://127.0.0.1:${server.address().port}` }, 90000).then(value => ({ value }), error => ({ rejected: true, message: error.message }));
  await deadline(received);
  const during = read();
  // The unloaded local planner attempt is charged before external fallback.
  const reservedCalls = during.payload.state.budget.planning_used;
  assert.equal(reservedCalls, 3); assert.equal(during.revision, before.revision + reservedCalls + 2);
  const counters = during.payload.state.counters;
  assert.equal(counters.inference.local_attempts, 1); assert.equal(counters.inference.local_failures, 1);
  assert.equal(counters.inference.external_attempts, 2); assert.equal(counters.inference.external_failures, 1);
  assert.equal(counters.inference.invalid_outputs, 1); assert.equal(counters.total_proposal_rejections, 1);
  assert.ok(!JSON.stringify(during).includes('MODEL_RAW_INVALID_RESPONSE_SENTINEL'));
  assert.equal(counters.signal_sequence, 2); assert.equal(during.payload.history.signals.length, 2);
  assert.deepEqual(during.payload.history.signals.map(signal => signal.kind), ['ModelError', 'MalformedDecision']);
  assert.equal(during.payload.state.disposition, 'suspended');
  assert.deepEqual(during.payload.state.objective, before.payload.state.objective);
  const child = client.child; assert.ok(child && child.pid);
  const exited = new Promise(resolve => child.once('exit', resolve)); child.kill('SIGKILL');
  await deadline(exited); const outcome = await deadline(pending); assert.equal(outcome.rejected, true);
  // Prevent the client's recovery supervisor from replacing this crashed process.
  await client.stop(1500); client = make(); assert.equal((await client.start()).state, 'ready');
  assert.equal(await client.getTaskState('active'), null); assert.deepEqual(read(), during);
  await client.startTask('failure', 'Inspect public results', false, 'profile', 'tab', 'direct_local_action', 40, [], undefined, undefined, storage);
  await client.observeTask('failure', { ...scope, generation: 1, url: 'https://example.test/', title: 'Public', pageText: 'Inspect public results', fields: [], nodes: [{ targetId: 1, nodeId: 'control', role: 'button', name: 'Inspect results', isActionable: true, boundingBox: { x: 1, y: 1, width: 100, height: 30, centerX: 51, centerY: 16 } }] });
  await client.writeTaskCheckpoint('failure', storage, text => ({ text, needs_user_input: false }), { isCurrent: () => true });
  // An external SQLite writer removes the enrolled row; absence cannot opt out.
  execFileSync('python3', ['-c', "import sqlite3,sys\nc=sqlite3.connect(sys.argv[1])\nc.execute('delete from checkpoints where task_id=?',('failure',))\nc.commit()", db]);
  const requestsBeforeFailure = providerRequests;
  await assert.rejects(() => client.nextTaskAction('failure', scope, { provider: 'ollama', model: 'stalled-fixture', endpoint: `http://127.0.0.1:${server.address().port}` }, 5000), /durably reserved|operational_checkpoint_failed/);
  assert.equal(providerRequests, requestsBeforeFailure);
  assert.equal((await client.getTaskState('failure')).status, 'Suspended');
  const report = { passed: true, realSdkRustSqlite: true, independentPythonReadback: true, providerHeldDuringDiskRead: true, malformedProviderResponseProcessedBeforeHeldRetry: true, routeAttemptsFailuresAndSignalsPersisted: true, rawInvalidResponseAbsentFromCheckpoint: true, reservedCalls, localUnavailableAttemptAlsoCharged: true, budgetPersistedBeforeInferenceResponse: true, sanitizedObjectivePreserved: true, actualSigkill: true, missingEnrolledRowVetoesInference: true, storageFailureSuspendsTask: true, reservationSurvivesProcessRestart: true, restartInstallsNoTaskImplicitly: true, plannerIsStalledFixture: true, browserExecution: false, modelInference: false, productRestore: false, automaticMainChatHooks: false, deadlineIsNotPerformanceBenchmark: true, candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'), acceptance: 'not-attested' };
  if (process.env.OYVYO_PLANNING_PROGRESS_REPORT) fs.writeFileSync(process.env.OYVYO_PLANNING_PROGRESS_REPORT, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} finally { await client?.stop(1500); for (const res of responses) res.destroy(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); fs.rmSync(root, { recursive: true, force: true }); } })().catch(error => { console.error(error); process.exitCode = 1; });
