/* Real SDK/native broker/SQLite retention proof. Tasks are admitted through an
 * explicit route; no model or browser execution. Python reads the database and
 * seeds the declared full-suspended fixture to check fail-closed capacity. */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = process.env.OYVYO_SIDECAR_PATH;
assert.ok(binary && fs.existsSync(binary));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-retention-'));
fs.mkdirSync(path.join(root, 'profiles/profile'), { recursive: true });
const database = path.join(root, 'profiles/profile/agent-operational.sqlite3');
const normal = { kind: 'normal', profile_id: 'profile' };
const privateMode = { kind: 'private', profile_id: 'profile', partition: 'private:session' };
const makeClient = () => new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
let client = makeClient();
const python = (code) => JSON.parse(execFileSync('python3', ['-c', code, database], { encoding: 'utf8' }));
const read = () => python("import sqlite3,json,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nprint(json.dumps(list(c.execute('select task_id,revision,payload,checksum,previous_payload,previous_checksum from checkpoints order by task_id'))))");
const start = async (id, storage) => client.startTask(id, 'Compare public results', false, 'profile', 'tab', 'direct_local_action', 40, [], undefined, undefined, storage);
const write = async (id, storage) => client.writeTaskCheckpoint(id, storage, text => ({ text, needs_user_input: false }), { isCurrent: () => true });
(async () => {
  try {
    assert.equal((await client.start()).state, 'ready');
    for (let i = 0; i < 32; i++) {
      const id = `terminal-${String(i).padStart(2, '0')}`;
      await start(id, normal); await write(id, normal); await client.cancelTask(id);
    }
    const before = read(); assert.equal(before.length, 32);
    assert.ok(before.every(row => JSON.parse(row[2]).state.disposition === 'cancelled'));
    await start('incoming', normal); assert.equal((await write('incoming', normal)).revision, 1);
    let rows = read(); assert.equal(rows.length, 32);
    assert.ok(!rows.some(row => row[0] === 'terminal-00'));
    assert.ok(rows.some(row => row[0] === 'terminal-01'));
    await client.cancelTask('incoming');
    await client.stop(1500); client = makeClient(); assert.equal((await client.start()).state, 'ready');
    await start('post-restart', normal); await write('post-restart', normal);
    rows = read(); assert.equal(rows.length, 32);
    // Lexical order is explicit, not a claim about oldest completion.
    assert.ok(!rows.some(row => row[0] === 'incoming'));
    assert.ok(rows.some(row => row[0] === 'post-restart'));
    await client.cancelTask('post-restart');
    const normalBeforePrivate = read();
    for (let i = 0; i < 33; i++) {
      const id = `private-${i}`;
      await start(id, privateMode); await write(id, privateMode); await client.cancelTask(id);
    }
    assert.deepEqual(read(), normalBeforePrivate);
    // Fixture injection is separate from the real native cancellation proof.
    python("import sqlite3,json,sys,hashlib\nc=sqlite3.connect(sys.argv[1])\nfor id,payload in list(c.execute('select task_id,payload from checkpoints')):\n v=json.loads(payload);v['state']['disposition']='suspended'\n raw=json.dumps(v,separators=(',',':'),ensure_ascii=False)\n c.execute('update checkpoints set payload=?,checksum=?,previous_payload=NULL,previous_checksum=NULL where task_id=?',(raw,hashlib.sha256(raw.encode()).hexdigest(),id))\nc.commit()\nprint('true')");
    const unresolved = read();
    await start('unresolved-overflow', normal);
    await assert.rejects(() => write('unresolved-overflow', normal));
    assert.deepEqual(read(), unresolved);
    const report = {
      passed: true, sdkNativeBrokerSqlite: true, independentPythonReadback: true,
      terminalPressureRetention: true, exactBoundedCount: 32, lexicalOrder: true,
      persistedAcrossRestart: true, privateRetentionDoesNotAlterNormalJournal: true,
      fullSuspendedJournalRejectedWithoutDeletion: true, suspendedRowsAreInjectedFixture: true,
      protectedBindingsAndCorruptionAndTransactionRollback: 'Rust retention tests',
      modelInference: false, browserExecution: false, productRestore: false, fullLifecycle: false,
      candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex'),
      acceptance: 'not-attested',
    };
    if (process.env.OYVYO_RETENTION_REPORT) fs.writeFileSync(process.env.OYVYO_RETENTION_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } finally {
    await client.stop(1500); fs.rmSync(root, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
