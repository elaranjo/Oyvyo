const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { verifyFiles } = require('./verify_windows_signatures.cjs');

function fixtures() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-authenticode-'));
  const files = ['Oyvyo.exe', 'Oyvyo Setup 0.1.0.exe', 'oyvyo-agent.exe'].map((name) => path.join(root, name));
  for (const file of files) fs.writeFileSync(file, 'synthetic unsigned fixture');
  return { root, files };
}

function runnerFor(thumbprints) {
  let index = 0;
  return () => ({ status: 0, stdout: JSON.stringify({ status: 'Valid', thumbprint: thumbprints[index++], subject: 'CN=Oyvyo Release Fixture' }), stderr: '' });
}

test('requires the packaged Oyvyo sidecar in addition to app and installer', (t) => {
  const f = fixtures(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  assert.throws(() => verifyFiles(f.files.slice(0, 2), { platform: 'win32', run: runnerFor([]), log() {} }), /oyvyo-agent\.exe/);
});

test('requires all signed artifacts to share one valid publisher certificate', (t) => {
  const f = fixtures(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const thumbprint = 'A'.repeat(40);
  const result = verifyFiles(f.files, { platform: 'win32', run: runnerFor([thumbprint, thumbprint, thumbprint]), log() {} });
  assert.deepEqual(result, { files: 3, signerThumbprint: thumbprint });
});

test('rejects a sidecar or installer signed by a different certificate', (t) => {
  const f = fixtures(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  assert.throws(() => verifyFiles(f.files, { platform: 'win32', run: runnerFor(['A'.repeat(40), 'A'.repeat(40), 'B'.repeat(40)]), log() {} }), /signer mismatch/);
});

test('refuses to attest Windows signatures from another operating system', (t) => {
  const f = fixtures(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  assert.throws(() => verifyFiles(f.files, { platform: 'darwin', run: runnerFor([]), log() {} }), /must run on Windows/);
});
