const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { verifyInstallationReceipt } = require('./verify_installation_receipt.cjs');

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-install-receipt-'));
  const contents = Buffer.from('synthetic signed installer');
  const artifact = path.join(root, 'Oyvyo Setup.exe');
  fs.writeFileSync(artifact, contents);
  const hash = value => crypto.createHash('sha256').update(value).digest('hex');
  const receipt = {
    schemaVersion: 1, status: 'passed', platform: 'win32', arch: 'x64',
    installationMethod: 'native package installer in an isolated test environment',
    sourceArtifact: { name: path.basename(artifact), bytes: contents.length, sha256: hash(contents) },
    installedCandidate: { executableSha256: hash('exe'), asarSha256: hash('asar'), appAsarSha256: hash('asar'), sidecarSha256: hash('sidecar') },
    externalRuntimeLookupDisabled: true,
    packagedSidecarProcessObserved: true,
    externalProviderTested: false,
    syntheticProviderResponseCount: 1,
    privateProfileIsolationVerified: true,
    sessionRestoreRuns: [{ status: 'passed', restoredPinnedTab: true, restoredBookmark: true, cleanExit: true, sessionEndFinalizedOnce: true, seededFromEarlierPackage: false }],
  };
  const receiptPath = path.join(root, 'receipt.json');
  fs.writeFileSync(receiptPath, JSON.stringify(receipt));
  return { root, artifact, receiptPath, receipt };
}

function addBaseline(f) {
  const hash = value => crypto.createHash('sha256').update(value).digest('hex');
  const identity = { executableSha256: hash('old-exe'), asarSha256: hash('old-asar'), appAsarSha256: hash('old-asar'), sidecarSha256: hash('old-sidecar') };
  const bytes = Buffer.from('old-installer');
  const file = path.join(f.root, 'Oyvyo Setup baseline.exe');
  fs.writeFileSync(file, bytes);
  f.receipt.baseline = { sourceArtifact: { name: path.basename(file), bytes: bytes.length, sha256: hash(bytes) }, installed: identity };
  f.receipt.upgrade = { sourceArtifactSha256: f.receipt.sourceArtifact.sha256, installed: f.receipt.installedCandidate };
  f.receipt.rollback = { installed: identity, profileSettingsSha256: hash('settings') };
  f.receipt.upgradeVerified = true;
  f.receipt.rollbackVerified = true;
  f.receipt.sessionRestoreRuns.push({ status: 'passed', restoredPinnedTab: true, restoredBookmark: true, cleanExit: true, sessionEndFinalizedOnce: true, seededFromEarlierPackage: true });
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  return { file, bytes, identity };
}

test('does not admit an install receipt without a prior package for upgrade and rollback', async (t) => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64'), /lifecycle_baseline_required/);
});

test('rejects source artifact hash drift and unsupported targets', async (t) => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  fs.writeFileSync(f.artifact, 'different installer');
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64'), /hash_mismatch/);
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'darwin-x64'), /target_unsupported/);
});

test('requires private isolation and a restored pinned session in install receipts', async (t) => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  addBaseline(f);
  assert.equal((await verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64', f.root)).status, 'verified');
  f.receipt.privateProfileIsolationVerified = false;
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64', f.root), /profile_lifecycle_evidence_invalid/);
});

test('requires bookmark continuity across every packaged session restore run', async (t) => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  addBaseline(f);
  f.receipt.sessionRestoreRuns[0].restoredBookmark = false;
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64', f.root), /profile_lifecycle_evidence_invalid/);
});

test('rejects installation receipts without runtime isolation and sidecar execution evidence', async (t) => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  addBaseline(f);
  f.receipt.packagedSidecarProcessObserved = false;
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64'), /runtime_execution_evidence_missing/);
});

test('requires matching baseline, upgrade and rollback identities when lifecycle evidence is present', async (t) => {
  const f = fixture(); t.after(() => fs.rmSync(f.root, { recursive: true, force: true }));
  const hash = value => crypto.createHash('sha256').update(value).digest('hex');
  const baseline = addBaseline(f);
  const initialSessionRun = { status: 'passed', restoredPinnedTab: true, restoredBookmark: true, cleanExit: true, sessionEndFinalizedOnce: true, seededFromEarlierPackage: false };
  const upgradedSessionRun = { ...initialSessionRun, seededFromEarlierPackage: true };
  f.receipt.sessionRestoreRuns = [initialSessionRun, upgradedSessionRun];
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64'), /baseline_artifact_missing/);
  assert.equal((await verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64', f.root)).status, 'verified');
  f.receipt.baseline.sourceArtifact = { ...f.receipt.sourceArtifact };
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64', f.root), /lifecycle_receipt_invalid/);
  f.receipt.baseline.sourceArtifact = { name: path.basename(baseline.file), bytes: baseline.bytes.length, sha256: hash(baseline.bytes) };
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  f.receipt.sessionRestoreRuns = [initialSessionRun];
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64', f.root), /lifecycle_receipt_invalid/);
  f.receipt.sessionRestoreRuns = [initialSessionRun, upgradedSessionRun];
  fs.writeFileSync(baseline.file, 'changed baseline');
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64', f.root), /baseline_artifact_hash_mismatch/);
  fs.writeFileSync(baseline.file, baseline.bytes);
  f.receipt.rollback.installed = f.receipt.installedCandidate;
  fs.writeFileSync(f.receiptPath, JSON.stringify(f.receipt));
  await assert.rejects(verifyInstallationReceipt(f.root, f.receiptPath, 'win32-x64', f.root), /lifecycle_receipt_invalid/);
});
