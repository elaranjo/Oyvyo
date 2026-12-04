/* Isolated fault injection: drop a committed write receipt and terminate its sidecar. */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const { PassThrough } = require('node:stream');
const assert = require('node:assert/strict');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const binary = process.env.OYVYO_SIDECAR_PATH, destination = process.env.OYVYO_LOST_RECEIPT_REPORT;
assert.ok(binary && fs.existsSync(binary) && destination && !fs.existsSync(destination));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-lost-write-receipt-'));
const env = { ...process.env, OYVYO_USER_DATA_DIR: root };
let receiptDropped = false;
const spawnWithLostReceipt = (...args) => {
  const child = spawn(...args), nativeOutput = child.stdout, delivered = new PassThrough();
  child.stdout = delivered;
  let buffer = '';
  nativeOutput.setEncoding('utf8');
  nativeOutput.on('data', chunk => {
    buffer += chunk;
    for (;;) {
      const end = buffer.indexOf('\n');
      if (end < 0) break;
      const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
      let envelope;
      try { envelope = JSON.parse(line); } catch { envelope = null; }
      if (!receiptDropped && envelope?.response?.type === 'profile_store_written') {
        receiptDropped = true;
        child.kill('SIGKILL');
      } else if (!receiptDropped) delivered.write(line + '\n');
    }
  });
  nativeOutput.on('end', () => delivered.end());
  return child;
};
const client = new RustSidecarClient({ executablePath: path.resolve(binary), env, spawnProcess: spawnWithLostReceipt });
(async () => { try {
  assert.equal((await client.start()).state, 'ready');
  const data = { fixture: 'committed-before-lost-receipt' };
  await assert.rejects(client.writeProfileStore('profile-test', 'session', 1, data), { name: 'ProfileStoreWriteOutcomeUnknownError' });
  assert.equal(receiptDropped, true);
  await assert.rejects(client.writeProfileStore('profile-test', 'session', 1, { fixture: 'retry' }), { name: 'ProfileStoreWriteOutcomeUnknownError' });
  await client.stop(1500).catch(() => {});
  const verifier = new RustSidecarClient({ executablePath: path.resolve(binary), env });
  try {
    assert.equal((await verifier.start()).state, 'ready');
    assert.deepEqual((await verifier.readProfileStore('profile-test', 'session'))?.data, data);
  } finally { await verifier.stop(1500); }
  fs.writeFileSync(destination, JSON.stringify({ syntheticFixture: true, browserUi: false, realProvider: false,
    droppedCommittedReceipt: true, originalClientReportedUnknown: true, originalClientRetryBlocked: true,
    freshSidecarReadCommittedValue: true, candidateSha256: crypto.createHash('sha256').update(fs.readFileSync(binary)).digest('hex') }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log(JSON.stringify({ droppedCommittedReceipt: true, originalClientReportedUnknown: true, freshSidecarReadCommittedValue: true }));
} finally {
  await client.stop(1500).catch(() => {});
  fs.rmSync(root, { recursive: true, force: true });
} })().catch(error => { console.error(error); process.exitCode = 1; });
