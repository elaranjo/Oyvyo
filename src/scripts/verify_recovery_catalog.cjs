/* Real SDK/Rust read-only recovery catalog, independent SQLite reader and
 * process restart. No model/browser action or product restore is exercised. */
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), assert = require('node:assert/strict'), crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = process.env.OYVYO_SIDECAR_PATH; assert.ok(binary && fs.existsSync(binary));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-recovery-catalog-'));
const secret = 'CATALOG_RAW_VALUE_SENTINEL'; let client;
const file = profile => path.join(root, 'profiles', profile, 'agent-operational.sqlite3');
const python = (script, ...args) => execFileSync('python3', ['-c', script, ...args], { encoding: 'utf8' });
const rows = profile => JSON.parse(python("import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select task_id,revision,payload,checksum from checkpoints order by task_id').fetchall()\nassert all(hashlib.sha256(v[2].encode()).hexdigest()==v[3] for v in r)\nprint(json.dumps(r))", file(profile)));
const make = () => new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
async function seed(id, profile, storage) {
  fs.mkdirSync(path.join(root, 'profiles', profile), { recursive: true });
  await client.startTask(id, `Compare public results with ${secret}`, false, profile, `tab-${id}`, 'direct_local_action', 40, [], undefined, undefined, storage);
  return client.writeTaskCheckpoint(id, storage ?? { kind: 'normal', profile_id: profile }, text => ({ text: text.replaceAll(secret, '[redacted]'), needs_user_input: text.includes(secret) }), { isCurrent: () => true });
}
(async () => { try {
  client = make(); assert.equal((await client.start()).state, 'ready'); assert.ok(client.status.capabilities.includes('profile.operational-recovery-catalog.v1'));
  const normal = { kind: 'normal', profile_id: 'profile' };
  const receipt = await seed('active', 'profile', normal);
  await seed('terminal', 'profile', normal); await client.cancelTask('terminal');
  await seed('private', 'profile', { kind: 'private', profile_id: 'profile', partition: 'private:session' });
  await seed('other-task', 'other', { kind: 'normal', profile_id: 'other' });
  fs.mkdirSync(path.join(root, 'profiles/empty'), { recursive: true });
  const disk = rows('profile'); const catalog = await client.listOperationalRecovery('profile');
  assert.equal(catalog.entries.length, 1); const entry = catalog.entries[0];
  assert.equal(entry.task_id, 'active'); assert.equal(entry.revision, receipt.revision); assert.equal(entry.record_sha256, receipt.record_sha256);
  assert.equal(entry.active_owner, true); assert.equal(entry.needs_user_input, true); assert.ok(!JSON.stringify(catalog).includes(secret));
  assert.deepEqual(rows('profile'), disk); assert.equal(disk.some(row => row[0] === 'private'), false);
  assert.equal((await client.listOperationalRecovery('other')).entries[0].task_id, 'other-task');
  assert.equal((await client.listOperationalRecovery('empty')).entries.length, 0); assert.equal(fs.existsSync(file('empty')), false);
  await assert.rejects(() => client.listOperationalRecovery('missing')); assert.equal(fs.existsSync(path.dirname(file('missing'))), false);
  await assert.rejects(() => client.request('operational_recovery_list', { profile_id: '../profile' }));
  await client.stop(1500); client = make(); assert.equal((await client.start()).state, 'ready');
  const restarted = await client.listOperationalRecovery('profile');
  assert.deepEqual(restarted.entries[0], { ...entry, active_owner: false }); assert.equal(await client.getTaskState('active'), null); assert.deepEqual(rows('profile'), disk);
  await seed('corrupt-task', 'corrupt', { kind: 'normal', profile_id: 'corrupt' });
  python("import sqlite3,sys\nc=sqlite3.connect(sys.argv[1])\nc.execute(\"update checkpoints set checksum='corrupt'\")\nc.commit()", file('corrupt'));
  await assert.rejects(() => client.listOperationalRecovery('corrupt'), /unavailable/);
  await seed('future-task', 'future', { kind: 'normal', profile_id: 'future' });
  python("import sqlite3,sys\nc=sqlite3.connect(sys.argv[1])\nc.execute('pragma user_version=99')\nc.commit()", file('future'));
  await assert.rejects(() => client.listOperationalRecovery('future'), /unavailable/);
  assert.equal(Number(python("import sqlite3,sys\nc=sqlite3.connect(sys.argv[1])\nprint(c.execute('pragma user_version').fetchone()[0])", file('future')).trim()), 99);
  await seed('legacy-task', 'legacy', undefined);
  await assert.rejects(() => client.listOperationalRecovery('legacy'), /unavailable/);
  await client.releaseOperationalStorage(normal); await assert.rejects(() => client.listOperationalRecovery('profile'), /unavailable/);
  await client.stop(1500); client = make(); assert.equal((await client.start()).state, 'ready');
  await assert.rejects(() => client.listOperationalRecovery('profile'), /unavailable/);
  const report = { passed: true, realSdkRustSqlite: true, independentPythonReadback: true, exactRevisionAndDigest: true, redactedObjectiveAndMissingInput: true, activeOwnerReportedBeforeRestart: true,
    normalCatalogSurvivesRestartWithoutTaskAdmission: true, catalogQueriesKeepStoredPayloadsAndRevisionsUnchanged: true, privateAndTerminalEntriesExcluded: true, otherProfileIsolated: true,
    emptyProfileCreatesNoJournal: true, missingProfileNotRecreated: true, nativeTraversalRejected: true, corruptionNotHiddenAsEmpty: true, futureSchemaNotMigrated: true, legacyStorageModeNotAssumed: true,
    revokedProfileRejectedAcrossRestart: true, modelInference: false, browserExecution: false, productRestore: false, renderedUi: false,
    candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'), acceptance: 'not-attested' };
  if (process.env.OYVYO_RECOVERY_CATALOG_REPORT) fs.writeFileSync(process.env.OYVYO_RECOVERY_CATALOG_REPORT, JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report));
} finally { await client?.stop(1500); fs.rmSync(root, { recursive: true, force: true }); } })().catch(error => { console.error(error); process.exitCode = 1; });
