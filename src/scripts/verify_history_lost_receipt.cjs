/* Synthetic history recovery after a committed primary write loses its receipt. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { PassThrough } = require('node:stream');
const assert = require('node:assert/strict');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { ProfileStorageFactory } = require('../../dist/profiles/storage_factory');
const { HistoryStore } = require('../../dist/history/history_store');
const binary = process.env.OYVYO_SIDECAR_PATH, destination = process.env.OYVYO_HISTORY_RECEIPT_REPORT;
assert.ok(binary && fs.existsSync(binary) && destination && !fs.existsSync(destination));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-history-lost-receipt-'));
const env = { ...process.env, OYVYO_USER_DATA_DIR: root };
const context = { id: 'profile-test', name: 'Synthetic', partition: 'persist:fixture', isDefault: true, status: 'active' };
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
  const base = Date.now() - 10_000;
  active = makeClient(); assert.equal((await active.start()).state, 'ready');
  let store = new HistoryStore({ storageFactory: factory, profileContext: context, persistence: persistence(active) });
  await store.initialize();
  await store.recordVisit({ url: 'https://example.test/before', title: 'Before', transition: 'typed', timestamp: base });
  await store.flush(); await store.close(); await active.stop(1500);
  const fallback = factory.getStoreFilePath(context.id, 'browser-history');

  active = makeClient(dropReceipt); assert.equal((await active.start()).state, 'ready');
  store = new HistoryStore({ storageFactory: factory, profileContext: context, persistence: persistence(active) });
  await store.initialize();
  const fallbackBefore = fs.readFileSync(fallback, 'utf8');
  armed = true;
  await store.recordVisit({ url: 'https://example.test/after', title: 'After', transition: 'typed', timestamp: base + 5000 });
  await assert.rejects(store.flush(), { name: 'ProfileStoreWriteOutcomeUnknownError' });
  assert.equal(receiptDropped, true);
  assert.equal(fs.readFileSync(fallback, 'utf8'), fallbackBefore);
  await assert.rejects(store.flush(), { name: 'ProfileStoreWriteOutcomeUnknownError' });
  await assert.rejects(store.close(), { name: 'ProfileStoreWriteOutcomeUnknownError' });
  assert.equal(store.indexRepository, null);
  await active.stop(1500).catch(() => {});

  active = makeClient(); assert.equal((await active.start()).state, 'ready');
  store = new HistoryStore({ storageFactory: factory, profileContext: context, persistence: persistence(active) });
  await store.initialize();
  const items = store.query().items;
  const urls = items.map(item => item.url);
  assert.ok(urls.includes('https://example.test/before') && urls.includes('https://example.test/after'));
  assert.equal(items.find(item => item.url === 'https://example.test/after')?.visitCount, 1, 'Failed retries must not duplicate the indexed visit');
  const persisted = await active.readProfileStore(context.id, 'history');
  assert.ok(persisted?.data?.visits?.['https://example.test/after']);
  await store.close(); await active.stop(1500); active = undefined;
  fs.writeFileSync(destination, JSON.stringify({ syntheticFixture: true, browserUi: false, wholeAppRestart: false,
    lostCommittedReceipt: true, unknownReported: true, sameInstanceRetryBlocked: true, fallbackPreservedUntilRestart: true,
    failedCloseReleasedIndex: true, freshHistoryRecoveredBothVisits: true, noDuplicateVisit: true, primaryContainsNewVisit: true,
    candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex') }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ lostCommittedReceipt: true, freshHistoryRecoveredBothVisits: true }));
} finally { if (active) await active.stop(1500).catch(() => {}); fs.rmSync(root, { recursive: true, force: true }); }
})().catch(error => { console.error(error); process.exitCode = 1; });
