const test = require('node:test');
const assert = require('node:assert/strict');
const { inspectTrackedPaths } = require('./verify_evidence_tree.cjs');

test('allows a reviewed compact summary under docs/evidence', () => {
  const violations = inspectTrackedPaths(
    ['docs/evidence/summaries/synthetic-delivery.json'],
    () => Buffer.from('{"schemaVersion":1,"synthetic":true}\n'),
  );
  assert.deepEqual(violations, []);
});

test('rejects a Chromium profile and a build target embedded in evidence', () => {
  const violations = inspectTrackedPaths(
    [
      'docs/evidence/smoke/profile-chromium/Preferences',
      'docs/evidence/diagnostic/target/release/oyvyo-agent',
    ],
    () => Buffer.from('synthetic text'),
  );
  assert.deepEqual(violations.map(item => item.reason), [
    'browser profile directory',
    'build target directory',
  ]);
});

test('rejects persisted SQLite state and native executable content', () => {
  const violations = inspectTrackedPaths(
    ['docs/evidence/smoke/browser-state.bin', 'docs/evidence/diagnostic/sidecar'],
    relativePath => relativePath.endsWith('.bin')
      ? Buffer.from('SQLite format 3\0')
      : Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 1]),
  );
  assert.deepEqual(violations.map(item => item.reason), ['SQLite database', 'native executable']);
});
