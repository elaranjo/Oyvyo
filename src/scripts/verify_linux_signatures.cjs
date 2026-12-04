/* eslint-disable @typescript-eslint/no-var-requires */
const crypto = require('node:crypto');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ARTIFACT_SUFFIXES = ['.AppImage', '.deb'];
const FINGERPRINT = /^(?:[A-F0-9]{40}|[A-F0-9]{64})$/i;
const BAD_GPG_STATUS = /\[GNUPG:\] (?:BADSIG|ERRSIG|EXPSIG|EXPKEYSIG|REVKEYSIG|KEYEXPIRED|KEYREVOKED|NO_PUBKEY)\b/;

function checkedFile(file, label) {
  let stat;
  try { stat = fs.lstatSync(file); } catch { throw new Error(`Missing Linux release ${label}.`); }
  if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Linux release ${label} must be a regular file.`);
  return stat;
}

function sha256(file) {
  const hash = crypto.createHash('sha256');
  const descriptor = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    let bytesRead;
    while ((bytesRead = fs.readSync(descriptor, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, bytesRead));
    }
    return hash.digest('hex');
  } finally {
    fs.closeSync(descriptor);
  }
}

function parseManifest(text) {
  if (typeof text !== 'string' || !text.endsWith('\n')) throw new Error('Linux SHA256SUMS must end with a newline.');
  const lines = text.slice(0, -1).split('\n');
  const rows = [];
  for (const line of lines) {
    const match = line.match(/^([a-f0-9]{64})  (.+)$/i);
    if (!match || match[2] !== path.basename(match[2]) || /[\\/\0\r\n]/.test(match[2]) || !/\.(?:AppImage|deb)$/.test(match[2])) {
      throw new Error('Linux SHA256SUMS contains an invalid artifact entry.');
    }
    rows.push({ digest: match[1].toLowerCase(), name: match[2] });
  }
  if (rows.length === 0 || new Set(rows.map(row => row.name)).size !== rows.length) {
    throw new Error('Linux SHA256SUMS must list each artifact once.');
  }
  return rows;
}

function signatureFingerprint(result, file, expectedFingerprint) {
  if (result.error) throw new Error(`GPG could not verify ${path.basename(file)}.`);
  if (result.status !== 0) throw new Error(`GPG rejected the signature for ${path.basename(file)}.`);
  const statusText = `${result.stdout || ''}\n${result.stderr || ''}`;
  if (BAD_GPG_STATUS.test(statusText)) throw new Error(`GPG reported an invalid or expired signature for ${path.basename(file)}.`);
  const valid = statusText.split(/\r?\n/).filter(line => line.startsWith('[GNUPG:] VALIDSIG '));
  if (valid.length !== 1) throw new Error(`GPG did not return one unambiguous valid signature for ${path.basename(file)}.`);
  const fields = valid[0].trim().split(/\s+/);
  const fingerprints = fields.slice(2).filter(value => FINGERPRINT.test(value)).map(value => value.toUpperCase());
  const signerFingerprint = fingerprints[0];
  const primaryFingerprint = fingerprints.at(-1);
  if (!signerFingerprint || primaryFingerprint !== expectedFingerprint) {
    throw new Error(`GPG signer fingerprint does not match the pinned release key for ${path.basename(file)}.`);
  }
  return primaryFingerprint;
}

function verifyLinuxRelease(releaseDirectory, {
  platform = process.platform,
  expectedFingerprint = process.env.OYVYO_RELEASE_GPG_FINGERPRINT,
  run = spawnSync,
  log = console.log,
} = {}) {
  if (platform !== 'linux') throw new Error('Linux signature verification must run on Linux.');
  if (typeof expectedFingerprint !== 'string' || !FINGERPRINT.test(expectedFingerprint)) {
    throw new Error('Set OYVYO_RELEASE_GPG_FINGERPRINT to the pinned full primary-key fingerprint.');
  }
  const pinnedFingerprint = expectedFingerprint.toUpperCase();
  const directory = path.resolve(releaseDirectory || '');
  let directoryStat;
  try { directoryStat = fs.lstatSync(directory); } catch {}
  if (!releaseDirectory || !directoryStat?.isDirectory() || directoryStat.isSymbolicLink()) {
    throw new Error('Usage: node verify_linux_signatures.cjs <release-directory>');
  }

  const artifacts = fs.readdirSync(directory)
    .filter(name => ARTIFACT_SUFFIXES.some(suffix => name.endsWith(suffix)))
    .sort();
  if (artifacts.length === 0) throw new Error('No .AppImage or .deb release artifacts found.');
  for (const name of artifacts) checkedFile(path.join(directory, name), 'artifact');

  const manifest = path.join(directory, 'SHA256SUMS');
  checkedFile(manifest, 'SHA256SUMS manifest');
  const manifestText = fs.readFileSync(manifest, 'utf8');
  const rows = parseManifest(manifestText);
  if (rows.map(row => row.name).sort().join('\n') !== artifacts.join('\n')) {
    throw new Error('Linux SHA256SUMS does not list exactly the release artifacts.');
  }
  for (const row of rows) {
    if (sha256(path.join(directory, row.name)) !== row.digest) {
      throw new Error(`Linux SHA256SUMS digest mismatch for ${row.name}.`);
    }
  }

  const signedFiles = [...artifacts, 'SHA256SUMS'];
  for (const name of signedFiles) {
    const file = path.join(directory, name);
    const signature = `${file}.asc`;
    checkedFile(signature, `detached signature for ${name}`);
    const result = run('gpg', ['--batch', '--no-auto-key-retrieve', '--status-fd=1', '--verify', signature, file], { encoding: 'utf8' });
    signatureFingerprint(result, file, pinnedFingerprint);
  }

  log(`GPG signatures, pinned fingerprint, and SHA256SUMS verified for ${artifacts.length} Linux artifact(s).`);
  return { artifacts: artifacts.length, verifiedSignatures: signedFiles.length, signerFingerprint: pinnedFingerprint,
    manifestSha256: sha256(manifest) };
}

if (require.main === module) verifyLinuxRelease(process.argv[2] || 'release');

module.exports = { verifyLinuxRelease, parseManifest, signatureFingerprint, sha256 };
