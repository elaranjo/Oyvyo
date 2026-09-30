/* eslint-disable @typescript-eslint/no-var-requires */
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const appPath = path.resolve(process.argv[2] || '');
if (!process.argv[2] || !fs.existsSync(appPath) || !appPath.endsWith('.app')) {
  throw new Error('Usage: node verify_macos_release.cjs <signed-and-notarized.app>');
}

for (const [command, args] of [
  ['codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath]],
  ['spctl', ['--assess', '--verbose=2', '--type', 'exec', appPath]],
  ['xcrun', ['stapler', 'validate', appPath]],
]) {
  const result = spawnSync(command, args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`${command} rejected ${path.basename(appPath)}: ${(result.stderr || result.stdout).trim()}`);
  }
  console.log(`${command} validation passed for ${path.basename(appPath)}.`);
}
