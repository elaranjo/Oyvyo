/* Synthetic session restart after a committed Rust write loses its receipt. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { PassThrough } = require('node:stream');
const assert = require('node:assert/strict');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { ProfileStorageFactory } = require('../../dist/profiles/storage_factory');
const { SessionStore } = require('../../dist/session/session_store');
const binary = process.env.OYVYO_SIDECAR_PATH, destination = process.env.OYVYO_SESSION_RECEIPT_REPORT;
assert.ok(binary && fs.existsSync(binary) && destination && !fs.existsSync(destination));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-session-lost-receipt-'));
const env = { ...process.env, OYVYO_USER_DATA_DIR: root };
const context = { id: 'profile-test', name: 'Synthetic', partition: 'persist:fixture', isDefault: true, status: 'active' };
const windows = (name) => [{ id: name, tabs: [{ id: `${name}-tab`, url: `https://example.test/${name}`, title: name }], activeTabIndex: 0 }];
const makeClient = spawnProcess => new RustSidecarClient({ executablePath: path.resolve(binary), env, ...(spawnProcess ? { spawnProcess } : {}) });
const persistence = client => ({ read: (id, kind) => client.readProfileStore(id, kind), write: (id, kind, version, data) => client.writeProfileStore(id, kind, version, data) });
let receiptDropped = false, armed = false;
const dropReceipt = (...args) => {
  const child = spawn(...args), nativeOutput = child.stdout, delivered = new PassThrough();
  child.stdout = delivered;
  let buffer = '';
  nativeOutput.setEncoding('utf8');
  nativeOutput.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      const end = buffer.indexOf('\n'); if (end < 0) break;
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      let message; try { message = JSON.parse(line); } catch { message = null; }
      if (armed && !receiptDropped && message?.response?.type === 'profile_store_written') { receiptDropped = true; child.kill('SIGKILL'); }
      else if (!receiptDropped) delivered.write(line + '\n');
    }
  });
  nativeOutput.on('end', () => delivered.end());
  return child;
};
let active;
(async () => { try {
  const factory = new ProfileStorageFactory({ baseDir: path.join(root, 'profiles') });
  active = makeClient(); assert.equal((await active.start()).state, 'ready');
  let store = new SessionStore({ storageFactory: factory, profileContext: context, persistence: persistence(active) });
  await store.initialize(); await store.saveSnapshot(windows('before')); store.close(); await active.stop(1500);
  const fallback = factory.getStoreFilePath(context.id, 'browser-session');

  active = makeClient(dropReceipt); assert.equal((await active.start()).state, 'ready');
  const observedPersistence = persistence(active);
  let initializationWrites = 0;
  const write = observedPersistence.write;
  observedPersistence.write = (...args) => { initializationWrites++; return write(...args); };
  store = new SessionStore({ storageFactory: factory, profileContext: context, persistence: observedPersistence });
  await store.initialize();
  assert.equal(initializationWrites, 0, 'Matching snapshots must not rewrite the primary store');
  const fallbackBefore = fs.readFileSync(fallback, 'utf8');
  armed = true;
  await assert.rejects(store.saveSnapshot(windows('after')), { name: 'ProfileStoreWriteOutcomeUnknownError' });
  assert.equal(receiptDropped, true);
  assert.equal(fs.readFileSync(fallback, 'utf8'), fallbackBefore, 'Unknown write must not update fallback');
  await assert.rejects(store.saveSnapshot(windows('retry')), /reconciliation is required/);
  store.close(); await active.stop(1500).catch(() => {});

  active = makeClient(); assert.equal((await active.start()).state, 'ready');
  store = new SessionStore({ storageFactory: factory, profileContext: context, persistence: persistence(active) });
  await store.initialize();
  const recovered = await store.getLatestSnapshot();
  assert.equal(recovered?.windows?.[0]?.id, 'after');
  assert.notEqual(fs.readFileSync(fallback, 'utf8'), fallbackBefore, 'Restart must reconcile fallback with the newer committed revision');
  store.close(); await active.stop(1500); active = undefined;
  fs.writeFileSync(destination, JSON.stringify({ syntheticFixture: true, browserUi: false, wholeAppRestart: false,
    lostCommittedReceipt: true, unknownReported: true, sameInstanceRetryBlocked: true,
    fallbackPreservedUntilRestart: true, identicalSnapshotDidNotRewrite: true, freshSessionRecoveredCommittedRevision: true,
    candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex') }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ lostCommittedReceipt: true, freshSessionRecoveredCommittedRevision: true }));
} finally { if (active) await active.stop(1500).catch(() => {}); fs.rmSync(root, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
