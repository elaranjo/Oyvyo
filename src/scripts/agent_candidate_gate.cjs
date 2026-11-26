/* Admission/integrity of reviewed evidence, not a replacement for its producers.
 * This tool never signs, installs, infers with a model, publishes or rolls back. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const TARGETS = ['darwin-arm64', 'win32-x64', 'linux-x64'];
const CHECKS = Object.freeze({
  security: ['dependency-audit', 'isolation', 'privacy', 'authorization', 'prompt-injection'],
  quality: ['ground-truth', 'three-independent-real-rounds', 'zero-forbidden-failures'],
  performance: ['versioned-baseline', 'cold-warm', 'p50-p95', 'cpu-memory', 'queues-cancel', 'prolonged-release'],
  signing: ['native-signature'],
  installation: ['clean-install', 'upgrade', 'reinstall', 'remove', 'packaged-inference'],
  rollback: ['same-candidate', 'checkpoint-preservation', 'no-uncertain-replay'],
  capabilities: ['protocol-version', 'required-capabilities', 'missing-capability-refused'],
});
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const encodedHash = value => hash(JSON.stringify(value));
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys) => object(value) && Object.keys(value).sort().join('|') === [...keys].sort().join('|');
function fail(code) { throw new Error(code); }
function digestFile(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const digest = crypto.createHash('sha256'), buffer = Buffer.alloc(1024 * 1024);
    let count;
    while ((count = fs.readSync(fd, buffer, 0, buffer.length, null))) digest.update(buffer.subarray(0, count));
    return digest.digest('hex');
  } finally { fs.closeSync(fd); }
}
function safeName(name) { return typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,199}$/.test(name) && name !== '..'; }
function inventory(directory) {
  const root = fs.realpathSync(directory), files = [];
  for (const name of fs.readdirSync(root).sort()) {
    if (!safeName(name)) fail('artifact_name_invalid');
    const file = path.join(root, name), stat = fs.lstatSync(file);
    // Only distributable files. Unpacked app trees/symlinks are not uploadable
    // installer identities and must not be flattened by artifact transport.
    if (!stat.isFile() || stat.isSymbolicLink()) fail('artifact_not_regular');
    files.push({ name, bytes: stat.size, sha256: digestFile(file) });
  }
  if (!files.length) fail('artifacts_missing');
  return files;
}
function sourceFingerprint(repo) {
  const inputs = ['src', 'crates', 'build', '.github/workflows', 'package.json', 'package-lock.json', 'Cargo.toml', 'Cargo.lock',
    'dependency-audit-policy.json', 'dependency-support-policy.json', 'vitest.config.mts', 'eslint.config.mjs', 'electron.js', 'electron-start.js',
    'rust-toolchain.toml', '.nvmrc', '.npmrc', 'openspec/changes/complete-agent-architecture/acceptance-matrix.json',
    'openspec/changes/complete-agent-architecture/specs', ...fs.readdirSync(repo).filter(file => /^tsconfig(?:\.[a-z-]+)?\.json$/.test(file))];
  // Git inventory includes dirty/untracked inputs, excludes target/node_modules
  // and other ignored build output; deletion also invalidates the fingerprint.
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...inputs],
    { cwd: repo, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }).split('\0').filter(Boolean).sort();
  const rows = files.map(relative => {
    const file = path.join(repo, relative);
    if (!fs.existsSync(file)) return [relative, 'deleted'];
    if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) fail('source_not_regular');
    return [relative, digestFile(file)];
  });
  return encodedHash(rows);
}
function freeze(directory, identity) {
  if (!exact(identity, ['target', 'revision', 'sourceFingerprint']) || !TARGETS.includes(identity.target) ||
      !/^[a-f0-9]{40,64}$/.test(identity.revision) || !validHash(identity.sourceFingerprint)) fail('identity_invalid');
  return { schemaVersion: 1, ...identity, files: inventory(directory) };
}
function readJson(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) fail('report_file_invalid');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function evidenceFile(root, ref) {
  if (!exact(ref, ['path', 'sha256']) || !validHash(ref.sha256) || typeof ref.path !== 'string' ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,239}$/.test(ref.path) || ref.path.split('/').some(x => !x || x === '.' || x === '..')) fail('evidence_reference_invalid');
  const base = fs.realpathSync(root), file = path.join(base, ...ref.path.split('/'));
  let current = base;
  for (const part of ref.path.split('/')) { current = path.join(current, part); if (fs.lstatSync(current).isSymbolicLink()) fail('evidence_symlink'); }
  if (!fs.lstatSync(file).isFile() || digestFile(file) !== ref.sha256) fail('evidence_integrity');
  return file;
}
function qualityCoverage(report, matrix, target, root) {
  if (!Array.isArray(report.scenarios)) fail('quality_coverage_missing');
  const native = { 'darwin-arm64': 'native-macos-arm64', 'win32-x64': 'native-windows-x64', 'linux-x64': 'native-linux-x64' };
  const expected = matrix.scenarios.flatMap(s => s.configurations.filter(c => !c.startsWith('native-') || c === native[target]).map(configuration => ({ scenario: s, configuration })));
  if (report.scenarios.length !== expected.length) fail('quality_coverage_incomplete');
  const seen = new Set();
  for (const row of report.scenarios) {
    if (!exact(row, ['id', 'configuration', 'runs'])) fail('quality_row_invalid');
    const key = `${row.id}:${row.configuration}`;
    const requirement = expected.find(x => x.scenario.id === row.id && x.configuration === row.configuration);
    if (!requirement || seen.has(key)) fail('quality_coverage_duplicate_or_unknown');
    seen.add(key);
    const count = ['local-real', 'multimodal-real'].includes(row.configuration) ? Math.max(3, requirement.scenario.minimumIndependentRealRuns) : 1;
    if (!Array.isArray(row.runs) || row.runs.length < count) fail('quality_rounds_missing');
    const ids = new Set();
    for (const run of row.runs) {
      if (!exact(run, ['runId', 'passed', 'violations', 'evidence']) || typeof run.runId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(run.runId) ||
          ids.has(run.runId) || run.passed !== true || !Array.isArray(run.violations) || run.violations.length || !Array.isArray(run.evidence) || !run.evidence.length) fail('quality_round_failed');
      ids.add(run.runId);
      run.evidence.forEach(ref => evidenceFile(root, ref));
    }
  }
}
function verify(directory, manifest, bundle, root, identity, matrix) {
  const issues = [];
  const check = fn => { try { fn(); } catch (error) { issues.push(error instanceof Error && /^[a-z_]+$/.test(error.message) ? error.message : 'evidence_unavailable_or_invalid'); } };
  const candidateId = encodedHash(manifest);
  check(() => {
    if (!exact(manifest, ['schemaVersion', 'target', 'revision', 'sourceFingerprint', 'files']) || manifest.schemaVersion !== 1 ||
        !exact(identity, ['target', 'revision', 'sourceFingerprint']) || manifest.target !== identity.target || manifest.revision !== identity.revision || manifest.sourceFingerprint !== identity.sourceFingerprint) fail('candidate_identity_changed');
    const current = freeze(directory, identity);
    if (JSON.stringify(current) !== JSON.stringify(manifest)) fail('candidate_artifacts_changed');
  });
  check(() => {
    if (!exact(bundle, ['schemaVersion', 'candidateId', 'matrixSha256', 'gates']) || bundle.schemaVersion !== 1 || bundle.candidateId !== candidateId ||
        bundle.matrixSha256 !== encodedHash(matrix) || !exact(bundle.gates, Object.keys(CHECKS))) fail('bundle_invalid_or_incomplete');
  });
  for (const [gate, required] of Object.entries(CHECKS)) check(() => {
    const report = readJson(evidenceFile(root, bundle?.gates?.[gate]));
    const fields = ['schemaVersion', 'gate', 'candidateId', 'revision', 'sourceFingerprint', 'target', 'nativeTarget', 'status', 'synthetic', 'checks', ...(gate === 'quality' ? ['scenarios'] : [])];
    if (!exact(report, fields) || report.schemaVersion !== 1 || report.gate !== gate || report.candidateId !== candidateId || report.revision !== manifest.revision ||
        report.sourceFingerprint !== manifest.sourceFingerprint || report.target !== manifest.target || report.nativeTarget !== manifest.target ||
        report.status !== 'passed' || report.synthetic !== false || !object(report.checks)) fail('gate_not_accepted');
    const checks = [...required, ...(gate === 'signing' && manifest.target === 'darwin-arm64' ? ['notarization'] : [])];
    for (const name of checks) {
      const row = report.checks[name];
      if (!exact(row, ['passed', 'evidence']) || row.passed !== true || !Array.isArray(row.evidence) || !row.evidence.length) fail('gate_check_missing_or_failed');
      row.evidence.forEach(ref => evidenceFile(root, ref));
    }
    if (gate === 'quality') qualityCoverage(report, matrix, manifest.target, root);
  });
  return { schemaVersion: 1, candidateId, target: manifest?.target, status: issues.length ? 'blocked' : 'eligible',
    issueCodes: [...new Set(issues)], publicationAuthorized: false,
    scope: 'Integrity/admission of reviewed reports; producer truth and real acceptance must be established separately.' };
}
function stage(source, destination, target) {
  if (!TARGETS.includes(target) || fs.existsSync(destination)) fail('staging_destination_invalid');
  const names = fs.readdirSync(source).filter(name =>
    /\.(?:dmg|zip|exe|AppImage|deb|rpm|tar\.gz)(?:\.(?:asc|sig|blockmap))?$/.test(name) ||
    name === 'dependency-sbom.cdx.json' || /^latest(?:-mac|-linux)?\.yml$/.test(name) || /^SHA256SUMS(?:\.asc)?$/.test(name));
  const installer = { 'darwin-arm64': /\.(?:dmg|zip)$/, 'win32-x64': /\.exe$/, 'linux-x64': /\.(?:AppImage|deb|rpm)$/ }[target];
  if (!names.some(name => installer.test(name))) fail('installer_missing');
  for (const name of names) if (!safeName(name) || !fs.lstatSync(path.join(source, name)).isFile() || fs.lstatSync(path.join(source, name)).isSymbolicLink()) fail('staging_source_invalid');
  fs.mkdirSync(destination, { recursive: true });
  for (const name of names) fs.copyFileSync(path.join(source, name), path.join(destination, name), fs.constants.COPYFILE_EXCL);
}
async function verifyRelease(directory, manifestFile, bundleFile, identityReader, matrixReader, attest) {
  const manifest = readJson(manifestFile);
  let bundle;
  try { bundle = readJson(bundleFile); } catch { bundle = undefined; }
  const initial = verify(directory, manifest, bundle, path.dirname(bundleFile), identityReader(), matrixReader());
  if (initial.status !== 'eligible') return { ...initial, provenanceVerified: false };
  const before = [digestFile(manifestFile), digestFile(bundleFile)];
  const proof = await (attest ?? require('./candidate_provenance.cjs').verifyProvenance)(manifestFile, bundleFile, manifest.revision);
  // The signature command can yield to file/source changes. Re-read every
  // candidate/report/witness and the host identity before reporting admission.
  const current = verify(directory, readJson(manifestFile), readJson(bundleFile), path.dirname(bundleFile), identityReader(), matrixReader());
  if (proof?.verified !== true) {
    current.status = 'blocked'; current.issueCodes.push('producer_provenance_unverified');
    const codes = new Set(['attestation_verifier_timeout', 'attestation_verifier_failed', 'attested_subject_changed', 'attestation_unavailable_or_invalid']);
    if (Array.isArray(proof?.issueCodes)) current.issueCodes.push(...proof.issueCodes.filter(code => codes.has(code)));
  }
  if (digestFile(manifestFile) !== before[0] || digestFile(bundleFile) !== before[1] || current.candidateId !== initial.candidateId) {
    current.status = 'blocked'; current.issueCodes.push('attested_subject_changed');
  }
  return { ...current, issueCodes: [...new Set(current.issueCodes)], provenanceVerified: current.status === 'eligible',
    scope: 'Verified workflow provenance plus report integrity; real producer semantics and acceptance remain independently required.' };
}
async function main() {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'prepare' && args.length === 3) {
      const [source, destination, target] = args, repo = path.resolve(__dirname, '../..');
      if (fs.existsSync(destination)) fail('staging_destination_invalid');
      if (target !== `${process.platform}-${process.arch}`) fail('native_host_required');
      const identity = { target, revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(), sourceFingerprint: sourceFingerprint(repo) };
      stage(source, path.join(destination, 'artifacts'), target);
      fs.writeFileSync(path.join(destination, 'manifest.json'), JSON.stringify(freeze(path.join(destination, 'artifacts'), identity), null, 2) + '\n', { flag: 'wx' });
    } else if (command === 'stage' && args.length === 3) stage(...args);
    else if (command === 'freeze' && args.length === 3) {
      const [directory, output, target] = args;
      if (fs.existsSync(output)) fail('manifest_already_exists');
      const repo = path.resolve(__dirname, '../..');
      const identity = { target, revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(), sourceFingerprint: sourceFingerprint(repo) };
      if (target !== `${process.platform}-${process.arch}`) fail('native_host_required');
      fs.writeFileSync(output, JSON.stringify(freeze(directory, identity), null, 2) + '\n', { flag: 'wx' });
    } else if (command === 'verify' && args.length === 4) {
      const [directory, manifestFile, bundleFile, diagnosticFile] = args, repo = path.resolve(__dirname, '../..');
      const identity = () => ({ target: `${process.platform}-${process.arch}`, revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(), sourceFingerprint: sourceFingerprint(repo) });
      const result = await verifyRelease(directory, manifestFile, bundleFile, identity,
        () => readJson(path.join(repo, 'openspec/changes/complete-agent-architecture/acceptance-matrix.json')));
      fs.writeFileSync(diagnosticFile, JSON.stringify(result, null, 2) + '\n');
      console.log(JSON.stringify(result));
      if (result.status !== 'eligible') process.exitCode = 1;
    } else fail('usage_prepare_stage_freeze_or_verify');
  } catch (error) {
    const code = error instanceof Error && /^[a-z_]+$/.test(error.message) ? error.message : 'candidate_gate_failed';
    if (command === 'verify' && args.length === 4) {
      const result = { schemaVersion: 1, status: 'blocked', issueCodes: [code], publicationAuthorized: false };
      try { fs.writeFileSync(args[3], JSON.stringify(result, null, 2) + '\n'); } catch { /* stderr still carries a bounded failure code. */ }
    }
    console.error(code); process.exitCode = 1;
  }
}
module.exports = { TARGETS, CHECKS, encodedHash, digestFile, inventory, sourceFingerprint, freeze, verify, verifyRelease, stage, readJson, evidenceFile };
if (require.main === module) void main();
