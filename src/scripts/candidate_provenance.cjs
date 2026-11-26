/* Production verifier uses GitHub's signature verifier, never a caller's
 * claimed certificate/predicate fields. No attestation is issued by this tool. */
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { digestFile } = require('./agent_candidate_gate.cjs');
const POLICY = Object.freeze({ repository: 'elaranjo/Aether-Browser', workflow: 'elaranjo/Aether-Browser/.github/workflows/release-validation.yml',
  issuer: 'https://token.actions.githubusercontent.com', predicate: 'https://slsa.dev/provenance/v1' });
function argumentsFor(file, revision) {
  if (typeof file !== 'string' || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(revision)) throw new Error('attestation_identity_invalid');
  return ['attestation', 'verify', path.resolve(file), '--repo', POLICY.repository, '--signer-workflow', POLICY.workflow,
    '--signer-digest', revision, '--source-digest', revision, '--cert-oidc-issuer', POLICY.issuer,
    '--predicate-type', POLICY.predicate];
}
function execute(args) {
  return new Promise(resolve => {
    // No stdout/stderr is copied to diagnostics or exposed as authority.
    const child = spawn('gh', args, { shell: false, stdio: 'ignore', windowsHide: true });
    let timedOut = false, killTimer, failed = false;
    const timer = setTimeout(() => {
      timedOut = true; child.kill('SIGTERM');
      killTimer = setTimeout(() => child.kill('SIGKILL'), 1000);
    }, 45000);
    child.on('error', () => { failed = true; });
    child.once('close', (exitCode, signal) => {
      clearTimeout(timer); clearTimeout(killTimer);
      resolve({ exitCode: failed ? null : exitCode, signal: signal ?? null, timedOut });
    });
  });
}
function subjectHash(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) throw new Error('attestation_subject_invalid');
  return digestFile(file);
}
async function verifySubjects(subjects, revision, run = execute) {
  if (!Array.isArray(subjects) || !subjects.length || subjects.length > 8 || subjects.some(row => !Array.isArray(row) || row.length !== 2 || typeof row[0] !== 'string') || new Set(subjects.map(row => row[0])).size !== subjects.length) {
    return { verified: false, policy: POLICY, checks: [], issueCodes: ['attestation_subjects_invalid'] };
  }
  const checks = [], issues = [];
  for (const [subject, file] of subjects) {
    let before;
    try {
      const args = argumentsFor(file, revision); before = subjectHash(file);
      const result = await run(args);
      const verified = result?.exitCode === 0 && result?.signal === null && result?.timedOut === false;
      if (!verified) issues.push(result?.timedOut === true ? 'attestation_verifier_timeout' : 'attestation_verifier_failed');
      if (subjectHash(file) !== before) issues.push('attested_subject_changed');
      checks.push({ subject, sha256: before, verified });
    } catch { issues.push('attestation_unavailable_or_invalid'); checks.push({ subject, verified: false }); }
    if (issues.length) break;
  }
  if (!issues.length) {
    for (let index = 0; index < subjects.length; index++) {
      try {
        if (subjectHash(subjects[index][1]) !== checks[index].sha256) {
          checks[index].verified = false; issues.push('attested_subject_changed');
        }
      } catch { checks[index].verified = false; issues.push('attested_subject_changed'); }
    }
  }
  return { verified: issues.length === 0, policy: POLICY, checks, issueCodes: [...new Set(issues)] };
}
function verifyProvenance(manifestFile, bundleFile, revision, run) {
  return verifySubjects([['manifest', manifestFile], ['bundle', bundleFile]], revision, run);
}
module.exports = { POLICY, argumentsFor, verifyProvenance, verifySubjects };
