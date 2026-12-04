/* eslint-disable @typescript-eslint/no-var-requires */
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const appPath = path.resolve(process.argv[2] || '');

function runChecked(command, args, label, run) {
  const result = run(command, args, { encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} rejected ${label}: ${(result.stderr || result.stdout).trim()}`);
  return result;
}

function teamIdentifier(output, label) {
  const match = /(?:^|\r?\n)TeamIdentifier=([A-Z0-9]+)(?:\r?\n|$)/i.exec(output);
  if (!match || match[1].toLowerCase() === 'notset') throw new Error(`Could not verify Developer ID Team ID for ${label}.`);
  return match[1].toUpperCase();
}

function verifyRelease(inputAppPath, { platform = process.platform, run = spawnSync, log = console.log } = {}) {
  if (platform !== 'darwin') throw new Error('macOS signature verification must run on macOS.');
  const resolvedAppPath = path.resolve(inputAppPath || '');
  if (!inputAppPath || !resolvedAppPath.endsWith('.app') || !fs.existsSync(resolvedAppPath) ||
      !fs.statSync(resolvedAppPath).isDirectory()) {
    throw new Error('Usage: node verify_macos_release.cjs <signed-and-notarized.app>');
  }
  const sidecarPath = path.join(resolvedAppPath, 'Contents', 'Resources', 'bin', 'oyvyo-agent');
  if (!fs.existsSync(sidecarPath) || !fs.statSync(sidecarPath).isFile()) throw new Error('Signed macOS app is missing Resources/bin/oyvyo-agent.');

  runChecked('codesign', ['--verify', '--deep', '--strict', '--verbose=2', resolvedAppPath], path.basename(resolvedAppPath), run);
  runChecked('codesign', ['--verify', '--strict', '--verbose=2', sidecarPath], 'oyvyo-agent sidecar', run);
  runChecked('spctl', ['--assess', '--verbose=2', '--type', 'exec', resolvedAppPath], path.basename(resolvedAppPath), run);
  runChecked('xcrun', ['stapler', 'validate', resolvedAppPath], path.basename(resolvedAppPath), run);

  const appDetails = runChecked('codesign', ['-dv', '--verbose=4', resolvedAppPath], path.basename(resolvedAppPath), run);
  const sidecarDetails = runChecked('codesign', ['-dv', '--verbose=4', sidecarPath], 'oyvyo-agent sidecar', run);
  const appTeam = teamIdentifier(`${appDetails.stdout}\n${appDetails.stderr}`, path.basename(resolvedAppPath));
  const sidecarTeam = teamIdentifier(`${sidecarDetails.stdout}\n${sidecarDetails.stderr}`, 'oyvyo-agent sidecar');
  if (appTeam !== sidecarTeam) throw new Error('Signed macOS app and sidecar use different Developer ID teams.');

  log(`codesign, spctl, and notarization validation passed for ${path.basename(resolvedAppPath)} and oyvyo-agent (${appTeam}).`);
  return { appTeam, sidecarTeam, sidecarPath };
}

if (require.main === module) verifyRelease(appPath);

module.exports = { verifyRelease, teamIdentifier };
