const test = require('node:test');
const assert = require('node:assert/strict');
const { missingReleaseCredentials } = require('./assert_release_credentials.cjs');

test('requires each platform signing identity before its release build', () => {
  assert.deepEqual(missingReleaseCredentials('darwin-arm64', {
    CSC_LINK: 'certificate', APPLE_API_KEY: 'key', APPLE_API_KEY_ID: 'id', APPLE_API_ISSUER: 'issuer', APPLE_TEAM_ID: 'team',
  }), []);
  assert.deepEqual(missingReleaseCredentials('win32-x64', { WIN_CSC_LINK: 'certificate' }), []);
  assert.deepEqual(missingReleaseCredentials('linux-x64', {
    LINUX_GPG_PRIVATE_KEY_B64: 'encoded-key', OYVYO_RELEASE_GPG_KEY: 'key',
    OYVYO_RELEASE_GPG_PASSPHRASE: 'passphrase', OYVYO_RELEASE_GPG_FINGERPRINT: 'a'.repeat(40),
  }), []);
});

test('reports only missing credential names without revealing values', () => {
  assert.deepEqual(missingReleaseCredentials('darwin-arm64', { CSC_LINK: 'secret-certificate' }), [
    'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER', 'APPLE_TEAM_ID',
  ]);
  assert.throws(() => missingReleaseCredentials('unknown', {}), /release_target_unsupported/);
});

test('allows an unprotected Linux signing key without a passphrase secret', () => {
  assert.deepEqual(missingReleaseCredentials('linux-x64', {
    LINUX_GPG_PRIVATE_KEY_B64: 'encoded-key', OYVYO_RELEASE_GPG_KEY: 'key',
    OYVYO_RELEASE_GPG_FINGERPRINT: 'a'.repeat(40),
  }), []);
});
