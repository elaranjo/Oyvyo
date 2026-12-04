const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { verifyLinuxRelease, sha256 } = require('./verify_linux_signatures.cjs');

const fingerprint = 'A'.repeat(40);

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-gpg-release-'));
  const names = ['Oyvyo-0.1.0.AppImage', 'oyvyo_0.1.0_amd64.deb'];
  const rows = names.map((name, index) => {
    const content = `synthetic Linux artifact ${index}`;
    fs.writeFileSync(path.join(root, name), content);
    return `${crypto.createHash('sha256').update(content).digest('hex')}  ${name}`;
  });
  fs.writeFileSync(path.join(root, 'SHA256SUMS'), `${rows.join('\n')}\n`);
  for (const name of [...names, 'SHA256SUMS']) fs.writeFileSync(path.join(root, `${name}.asc`), 'synthetic detached signature');
  return { root, names };
}

function goodRunner(expected = fingerprint) {
  return (command, args) => {
    assert.equal(command, 'gpg');
    assert.ok(args.includes('--no-auto-key-retrieve'));
    const artifact = args.at(-1);
    const signer = artifact.endsWith('.deb') ? 'B'.repeat(40) : expected;
    const status = `[GNUPG:] VALIDSIG ${signer} 20261202 1796230000 0 4 0 1 8 00 ${expected}\n`;
    return { status: 0, stdout: status, stderr: '' };
  };
}

test('verifies every artifact, manifest digest, detached signature, and pinned primary key', t => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const result = verifyLinuxRelease(f.root, { platform: 'linux', expectedFingerprint: fingerprint, run: goodRunner(), log() {} });
  assert.equal(result.artifacts, 2);
  assert.equal(result.verifiedSignatures, 3);
  assert.equal(result.signerFingerprint, fingerprint);
});

test('rejects a package changed after SHA256SUMS was signed', t => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  fs.appendFileSync(path.join(f.root, f.names[0]), 'tamper');
  assert.throws(() => verifyLinuxRelease(f.root, { platform: 'linux', expectedFingerprint: fingerprint, run: goodRunner(), log() {} }), /digest mismatch/);
});

test('rejects a signature from a different primary key', t => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  assert.throws(() => verifyLinuxRelease(f.root, { platform: 'linux', expectedFingerprint: fingerprint,
    run: goodRunner('C'.repeat(40)), log() {} }), /pinned release key/);
});

test('rejects incomplete, extra, or path-bearing manifests', t => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const manifest = path.join(f.root, 'SHA256SUMS');
  const original = fs.readFileSync(manifest, 'utf8');
  const rows = original.trimEnd().split('\n');
  const verify = () => verifyLinuxRelease(f.root, { platform: 'linux', expectedFingerprint: fingerprint, run: goodRunner(), log() {} });

  fs.writeFileSync(manifest, `${rows[0]}\n`);
  assert.throws(verify, /does not list exactly/);
  fs.writeFileSync(manifest, `${original}${'0'.repeat(64)}  extra.AppImage\n`);
  assert.throws(verify, /does not list exactly/);
  fs.writeFileSync(manifest, `${'0'.repeat(64)}  ../outside.deb\n`);
  assert.throws(verify, /invalid artifact entry/);
});

test('requires a pinned key and refuses to validate Linux signatures on another OS', t => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  assert.throws(() => verifyLinuxRelease(f.root, { platform: 'darwin', expectedFingerprint: fingerprint }), /must run on Linux/);
  assert.throws(() => verifyLinuxRelease(f.root, { platform: 'linux', expectedFingerprint: '' }), /pinned full primary-key fingerprint/);
});

test('hashes multi-megabyte artifacts in bounded chunks', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-gpg-hash-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const content = Buffer.alloc(3 * 1024 * 1024 + 17, 0x5a);
  const file = path.join(root, 'large.AppImage');
  fs.writeFileSync(file, content);
  assert.equal(sha256(file), crypto.createHash('sha256').update(content).digest('hex'));
});
