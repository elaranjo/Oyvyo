const TARGET_CREDENTIALS = Object.freeze({
  'darwin-arm64': ['CSC_LINK', 'APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER', 'APPLE_TEAM_ID'],
  'win32-x64': ['WIN_CSC_LINK'],
  'linux-x64': ['LINUX_GPG_PRIVATE_KEY_B64', 'OYVYO_RELEASE_GPG_KEY', 'OYVYO_RELEASE_GPG_FINGERPRINT'],
});

function missingReleaseCredentials(target, environment = process.env) {
  const required = TARGET_CREDENTIALS[target];
  if (!required) throw new Error('release_target_unsupported');
  return required.filter(name => typeof environment[name] !== 'string' || environment[name].trim().length === 0);
}

if (require.main === module) {
  try {
    const target = process.argv[2];
    const missing = missingReleaseCredentials(target);
    if (missing.length) throw new Error(`release_credentials_missing:${missing.join(',')}`);
    process.stdout.write(`Release credentials available for ${target}.\n`);
  } catch (error) {
    const message = error instanceof Error && /^[A-Za-z0-9_:,-]+$/.test(error.message) ? error.message : 'release_credentials_invalid';
    console.error(message);
    process.exitCode = 1;
  }
}

module.exports = { TARGET_CREDENTIALS, missingReleaseCredentials };
