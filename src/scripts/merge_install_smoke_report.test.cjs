const assert = require('node:assert/strict');
const test = require('node:test');
const { mergeInstallSmokeReport } = require('./merge_install_smoke_report.cjs');

test('keeps wrapper cleanup failure terminal while retaining child evidence', () => {
  const merged = mergeInstallSmokeReport(
    { status: 'passed', candidate: { sidecarSha256: 'a'.repeat(64) }, installedExecutable: 'Oyvyo' },
    { status: 'failed', installationMethod: 'native package installer', cleanupError: 'uninstall_failed' }
  );
  assert.equal(merged.status, 'failed');
  assert.equal(merged.cleanupError, 'uninstall_failed');
  assert.deepEqual(merged.candidate, { sidecarSha256: 'a'.repeat(64) });
  assert.equal(merged.installationMethod, 'native package installer');
});

test('preserves install wrapper failure over a successful app smoke', () => {
  const merged = mergeInstallSmokeReport(
    { status: 'passed', candidate: {} },
    { status: 'failed', installationMethod: 'native package installer', error: 'package_hash_mismatch' }
  );
  assert.equal(merged.status, 'failed');
  assert.equal(merged.installError, 'package_hash_mismatch');
});
