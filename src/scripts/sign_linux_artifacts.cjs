/* eslint-disable @typescript-eslint/no-var-requires */
const crypto = require('node:crypto');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const path = require('node:path');

if (process.platform !== 'linux') throw new Error('Linux artifact signing must run on Linux.');
const releaseDir = path.resolve(process.argv[2] || 'release');
const signingKey = process.env.OYVYO_RELEASE_GPG_KEY;
const signingPassphrase = process.env.OYVYO_RELEASE_GPG_PASSPHRASE;
if (!signingKey) throw new Error('Set OYVYO_RELEASE_GPG_KEY to the release signing key ID.');

const artifacts = fs.readdirSync(releaseDir)
  .filter((name) => name.endsWith('.AppImage') || name.endsWith('.deb'))
  .map((name) => path.join(releaseDir, name));
if (artifacts.length === 0) throw new Error(`No Linux release artifacts found in ${releaseDir}.`);

const digest = (file) => new Promise((resolve, reject) => {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(file);
  stream.on('error', reject);
  stream.on('data', (chunk) => hash.update(chunk));
  stream.on('end', () => resolve(hash.digest('hex')));
});

function sign(file) {
  const signature = `${file}.asc`;
  execFileSync('gpg', [
    ...(signingPassphrase ? ['--pinentry-mode', 'loopback', '--passphrase-fd', '0'] : []),
    '--batch', '--yes', '--armor', '--local-user', signingKey,
    '--detach-sign', '--output', signature, file,
  ], {
    input: signingPassphrase ? `${signingPassphrase}\n` : undefined,
    stdio: signingPassphrase ? ['pipe', 'pipe', 'pipe'] : ['ignore', 'pipe', 'pipe'],
  });
  execFileSync('gpg', ['--batch', '--verify', signature, file], { stdio: ['ignore', 'pipe', 'pipe'] });
  console.log(`GPG signature verified for ${path.basename(file)}.`);
}

(async () => {
  const rows = [];
  for (const artifact of artifacts) rows.push(`${await digest(artifact)}  ${path.basename(artifact)}`);
  const manifest = path.join(releaseDir, 'SHA256SUMS');
  fs.writeFileSync(manifest, `${rows.join('\n')}\n`, { mode: 0o644 });
  for (const artifact of [...artifacts, manifest]) sign(artifact);
})().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
