const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { installationArtifactIdentity } = require('./installation_artifact_identity.cjs');

test('binds the native install report to the exact package bytes', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-install-artifact-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'Oyvyo Setup.exe');
  const contents = Buffer.from('synthetic installer fixture');
  fs.writeFileSync(file, contents);
  assert.deepEqual(await installationArtifactIdentity(file), {
    name: 'Oyvyo Setup.exe', bytes: contents.length,
    sha256: crypto.createHash('sha256').update(contents).digest('hex'),
  });
});

test('rejects symlinked or non-file install artifacts', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-install-artifact-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const target = path.join(root, 'target.deb');
  const link = path.join(root, 'package.deb');
  fs.writeFileSync(target, 'synthetic package fixture');
  fs.symlinkSync(target, link);
  await assert.rejects(installationArtifactIdentity(link), /regular_file/);
  await assert.rejects(installationArtifactIdentity(root), /regular_file/);
});
