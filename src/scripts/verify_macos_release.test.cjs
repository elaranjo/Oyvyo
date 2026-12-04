const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { verifyRelease } = require('./verify_macos_release.cjs');

function fixture(includeSidecar = true) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-macos-signature-'));
  const app = path.join(root, 'Oyvyo.app');
  fs.mkdirSync(path.join(app, 'Contents', 'Resources', 'bin'), { recursive: true });
  if (includeSidecar) fs.writeFileSync(path.join(app, 'Contents', 'Resources', 'bin', 'oyvyo-agent'), 'synthetic unsigned fixture');
  return { root, app, sidecar: path.join(app, 'Contents', 'Resources', 'bin', 'oyvyo-agent') };
}

function runnerFor(appTeam, sidecarTeam = appTeam) {
  return (command, args) => {
    if (command === 'codesign' && args[0] === '-dv') {
      const team = args.at(-1).includes(`${path.sep}oyvyo-agent`) ? sidecarTeam : appTeam;
      return { status: 0, stdout: '', stderr: `TeamIdentifier=${team}\n` };
    }
    return { status: 0, stdout: '', stderr: '' };
  };
}

test('requires a separately signed sidecar inside the macOS app', (t) => {
  const f = fixture(false); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  assert.throws(() => verifyRelease(f.app, { platform: 'darwin', run: runnerFor('TEAM123456'), log() {} }), /missing Resources\/bin\/oyvyo-agent/);
});

test('verifies the app and sidecar against the same Developer ID team', (t) => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const calls = [];
  const result = verifyRelease(f.app, { platform: 'darwin', run: (...args) => { calls.push(args); return runnerFor('TEAM123456')(...args); }, log() {} });
  assert.equal(result.appTeam, 'TEAM123456');
  assert.equal(result.sidecarTeam, 'TEAM123456');
  assert.ok(calls.some(([command, args]) => command === 'codesign' && args.includes(f.sidecar)));
  assert.ok(calls.some(([command]) => command === 'spctl'));
  assert.ok(calls.some(([command]) => command === 'xcrun'));
});

test('rejects a sidecar signed by a different Developer ID team', (t) => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  assert.throws(() => verifyRelease(f.app, { platform: 'darwin', run: runnerFor('TEAM123456', 'TEAM654321'), log() {} }), /different Developer ID teams/);
});

test('refuses to attest macOS signatures from another operating system', (t) => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  assert.throws(() => verifyRelease(f.app, { platform: 'win32', run: runnerFor('TEAM123456'), log() {} }), /must run on macOS/);
});
