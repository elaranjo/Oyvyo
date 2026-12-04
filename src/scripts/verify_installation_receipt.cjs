const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const TARGETS = Object.freeze({
  'darwin-arm64': { platform: 'darwin', arch: 'arm64', extensions: ['.dmg'] },
  'win32-x64': { platform: 'win32', arch: 'x64', extensions: ['.exe'] },
  'linux-x64': { platform: 'linux', arch: 'x64', extensions: ['.deb'] },
});
const isHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function installedIdentityValid(value) {
  return value && ['executableSha256', 'asarSha256', 'appAsarSha256', 'sidecarSha256'].every(key => isHash(value[key])) &&
    value.asarSha256 === value.appAsarSha256;
}
async function digestFile(file) {
  const digest = crypto.createHash('sha256');
  await new Promise((resolve, reject) => {
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', chunk => digest.update(chunk));
    stream.on('end', resolve);
  });
  return digest.digest('hex');
}

async function verifyInstallationReceipt(releaseDirectory, receiptFile, target, baselineReleaseDirectory) {
  const expected = TARGETS[target];
  if (!expected) throw new Error('installation_target_unsupported');
  const root = path.resolve(releaseDirectory);
  const receiptPath = path.resolve(receiptFile);
  const receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
  if (!receipt || receipt.schemaVersion !== 1 || receipt.status !== 'passed' || receipt.platform !== expected.platform ||
      receipt.arch !== expected.arch || typeof receipt.installationMethod !== 'string' ||
      !receipt.installationMethod.includes('native package installer')) {
    throw new Error('installation_receipt_identity_invalid');
  }
  const artifact = receipt.sourceArtifact;
  if (!artifact || typeof artifact.name !== 'string' || path.basename(artifact.name) !== artifact.name ||
      !expected.extensions.includes(path.extname(artifact.name).toLowerCase()) || !Number.isSafeInteger(artifact.bytes) || artifact.bytes <= 0 ||
      !isHash(artifact.sha256)) throw new Error('installation_artifact_receipt_invalid');
  const artifactPath = path.join(root, artifact.name);
  const metadata = fs.lstatSync(artifactPath);
  if (metadata.isSymbolicLink() || !metadata.isFile() || metadata.size !== artifact.bytes || await digestFile(artifactPath) !== artifact.sha256) {
    throw new Error('installation_artifact_hash_mismatch');
  }
  const installed = receipt.installedCandidate;
  if (!installedIdentityValid(installed)) throw new Error('installed_candidate_identity_invalid');
  if (receipt.externalRuntimeLookupDisabled !== true || receipt.packagedSidecarProcessObserved !== true ||
      receipt.externalProviderTested !== false || !Number.isSafeInteger(receipt.syntheticProviderResponseCount) ||
      receipt.syntheticProviderResponseCount < 1) {
    throw new Error('installation_runtime_execution_evidence_missing');
  }
  if (receipt.baseline === undefined) throw new Error('installation_lifecycle_baseline_required');
  const sessionRuns = receipt.sessionRestoreRuns;
  if (receipt.privateProfileIsolationVerified !== true || !Array.isArray(sessionRuns) || sessionRuns.length === 0 ||
      sessionRuns.some(run => !run || run.status !== 'passed' || run.restoredPinnedTab !== true || run.restoredBookmark !== true || run.cleanExit !== true ||
        run.sessionEndFinalizedOnce !== true || typeof run.seededFromEarlierPackage !== 'boolean')) {
    throw new Error('installation_profile_lifecycle_evidence_invalid');
  }
  if (receipt.baseline !== undefined) {
    const baselineArtifact = receipt.baseline?.sourceArtifact;
    const baselineIdentity = receipt.baseline?.installed;
    const upgradeIdentity = receipt.upgrade?.installed;
    const rollbackIdentity = receipt.rollback?.installed;
    if (receipt.upgradeVerified !== true || receipt.rollbackVerified !== true ||
        !baselineArtifact || !isHash(baselineArtifact.sha256) || !Number.isSafeInteger(baselineArtifact.bytes) || baselineArtifact.bytes <= 0 ||
        typeof baselineArtifact.name !== 'string' || path.basename(baselineArtifact.name) !== baselineArtifact.name ||
        baselineArtifact.sha256 === artifact.sha256 ||
        !expected.extensions.includes(path.extname(baselineArtifact.name).toLowerCase()) ||
        !installedIdentityValid(baselineIdentity) || !installedIdentityValid(upgradeIdentity) || !installedIdentityValid(rollbackIdentity) ||
        JSON.stringify(baselineIdentity) === JSON.stringify(installed) ||
        JSON.stringify(upgradeIdentity) !== JSON.stringify(installed) ||
        JSON.stringify(rollbackIdentity) !== JSON.stringify(baselineIdentity) ||
        receipt.upgrade?.sourceArtifactSha256 !== artifact.sha256 ||
        !isHash(receipt.rollback?.profileSettingsSha256) ||
        !sessionRuns.some(run => run.seededFromEarlierPackage === true)) {
      throw new Error('installation_lifecycle_receipt_invalid');
    }
    if (!baselineReleaseDirectory) throw new Error('installation_baseline_artifact_missing');
    const baselinePath = path.join(path.resolve(baselineReleaseDirectory), baselineArtifact.name);
    const baselineMetadata = fs.lstatSync(baselinePath);
    if (baselineMetadata.isSymbolicLink() || !baselineMetadata.isFile() || baselineMetadata.size !== baselineArtifact.bytes ||
        await digestFile(baselinePath) !== baselineArtifact.sha256) {
      throw new Error('installation_baseline_artifact_hash_mismatch');
    }
  }
  return { status: 'verified', target, sourceArtifact: artifact, installedCandidate: installed,
    ...(receipt.baseline ? { baselineArtifact: receipt.baseline.sourceArtifact } : {}) };
}

if (require.main === module) {
  verifyInstallationReceipt(process.argv[2], process.argv[3], process.argv[4], process.argv[5] || undefined).then(result => {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  }).catch(error => {
    console.error(error instanceof Error ? error.message : 'installation_receipt_invalid');
    process.exitCode = 1;
  });
}

module.exports = { TARGETS, verifyInstallationReceipt };
