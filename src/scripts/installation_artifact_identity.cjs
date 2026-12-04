const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

async function installationArtifactIdentity(file) {
  const absolute = path.resolve(file);
  const metadata = fs.lstatSync(absolute);
  if (metadata.isSymbolicLink() || !metadata.isFile()) throw new Error('installation_artifact_must_be_regular_file');
  const digest = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(absolute);
    stream.on('error', reject);
    stream.on('data', (chunk) => digest.update(chunk));
    stream.on('end', resolve);
  });
  return { name: path.basename(absolute), bytes: metadata.size, sha256: digest.digest('hex') };
}

module.exports = { installationArtifactIdentity };
