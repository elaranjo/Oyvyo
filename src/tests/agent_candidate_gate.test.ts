import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const requireLocal = createRequire(path.join(process.cwd(), 'package.json'));
const gate = requireLocal('./src/scripts/agent_candidate_gate.cjs');
const temporary: string[] = [];
afterEach(() => { for (const dir of temporary.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const json = (p: string, value: unknown) => fs.writeFileSync(p, JSON.stringify(value));
function fixture(target = 'darwin-arm64') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-candidate-unit-')); temporary.push(root);
  const artifacts = path.join(root, 'artifacts'), evidence = path.join(root, 'evidence');
  fs.mkdirSync(artifacts); fs.mkdirSync(evidence);
  fs.writeFileSync(path.join(artifacts, 'app.dmg'), 'SYNTHETIC INSTALLER');
  const identity = { target, revision: 'a'.repeat(40), sourceFingerprint: 'b'.repeat(64) };
  const manifest = gate.freeze(artifacts, identity), candidateId = gate.encodedHash(manifest);
  const matrix = { scenarios: [{ id: 'fixture:01', configurations: ['contract', 'local-real', 'multimodal-real'], minimumIndependentRealRuns: 3 }] };
  const ref = (name: string) => ({ path: name, sha256: gate.digestFile(path.join(evidence, name)) });
  fs.writeFileSync(path.join(evidence, 'witness.json'), '{"fixture":true}');
  const witness = () => ref('witness.json');
  // All reports in this test are synthetic inputs to an admission algorithm.
  // Their claimed flags exercise schema rejection, never real acceptance.
  const reports: Record<string, any> = {};
  const bundle = { schemaVersion: 1, candidateId, matrixSha256: gate.encodedHash(matrix), gates: {} as Record<string, any> };
  function save(name: string) { json(path.join(evidence, name + '.json'), reports[name]); bundle.gates[name] = ref(name + '.json'); }
  for (const [name, checks] of Object.entries(gate.CHECKS) as [string, string[]][]) {
    const required = [...checks, ...(name === 'signing' && target === 'darwin-arm64' ? ['notarization'] : [])];
    reports[name] = { schemaVersion: 1, gate: name, candidateId, ...identity, nativeTarget: target, status: 'passed', synthetic: false,
      checks: Object.fromEntries(required.map(check => [check, { passed: true, evidence: [witness()] }])) };
    if (name === 'quality') reports[name].scenarios = matrix.scenarios.flatMap(s => s.configurations.map(configuration => ({
      id: s.id, configuration, runs: Array.from({ length: configuration === 'contract' ? 1 : 3 }, (_, i) => ({ runId: `run_${i}`, passed: true, violations: [], evidence: [witness()] })),
    })));
    save(name);
  }
  return { root, artifacts, evidence, identity, manifest, reports, bundle, matrix, save, ref,
    verify: () => gate.verify(artifacts, manifest, bundle, evidence, identity, matrix) };
}
describe('candidate integrity/admission, explicitly synthetic report fixtures', () => {
  it.each(gate.TARGETS as string[])('admits structurally complete evidence for %s without publishing', target => {
    expect(fixture(target).verify()).toMatchObject({ status: 'eligible', publicationAuthorized: false, issueCodes: [] });
  });
  it.each(Object.keys(gate.CHECKS))('blocks a missing mandatory %s gate', name => {
    const f = fixture(); delete f.bundle.gates[name]; expect(f.verify().status).toBe('blocked');
  });
  it.each(Object.keys(gate.CHECKS))('blocks a failed mandatory %s gate', name => {
    const f = fixture(); f.reports[name].status = 'failed'; f.save(name); expect(f.verify().issueCodes).toContain('gate_not_accepted');
  });
  it.each(['changed', 'extra', 'deleted', 'symlink'])('invalidates %s package bytes', mutation => {
    const f = fixture(), file = path.join(f.artifacts, 'app.dmg');
    if (mutation === 'changed') fs.writeFileSync(file, 'RECOMPILED');
    if (mutation === 'extra') fs.writeFileSync(path.join(f.artifacts, 'extra.zip'), 'EXTRA');
    if (mutation === 'deleted') fs.unlinkSync(file);
    if (mutation === 'symlink') { fs.unlinkSync(file); fs.symlinkSync(path.join(f.evidence, 'witness.json'), file); }
    expect(f.verify().status).toBe('blocked');
  });
  it.each(['revision', 'sourceFingerprint', 'target'])('blocks changed %s identity', field => {
    const f = fixture(); (f.identity as Record<string, string>)[field] = field === 'target' ? 'linux-x64' : 'c'.repeat(field === 'revision' ? 40 : 64);
    expect(f.verify().issueCodes).toContain('candidate_identity_changed');
  });
  it.each(['synthetic', 'nativeTarget', 'candidateId', 'schemaVersion', 'unknown-field'])('rejects incompatible %s receipt', field => {
    const f = fixture(); f.reports.security[field] = field === 'synthetic' ? true : field === 'schemaVersion' ? 2 : 'incompatible'; f.save('security');
    expect(f.verify().issueCodes).toContain('gate_not_accepted');
  });
  it('blocks receipt and witness tampering independently', () => {
    const f = fixture(); fs.appendFileSync(path.join(f.evidence, 'security.json'), ' '); expect(f.verify().issueCodes).toContain('evidence_integrity');
    f.save('security'); fs.appendFileSync(path.join(f.evidence, 'witness.json'), ' '); expect(f.verify().issueCodes).toContain('evidence_integrity');
  });
  it.each(['traversal', 'absolute', 'symlink'])('rejects %s evidence reference', variant => {
    const f = fixture();
    if (variant === 'symlink') { fs.symlinkSync(path.join(f.evidence, 'security.json'), path.join(f.evidence, 'alias.json')); f.bundle.gates.security = f.ref('alias.json'); }
    else f.bundle.gates.security.path = variant === 'traversal' ? '../security.json' : '/security.json';
    expect(f.verify().status).toBe('blocked');
  });
  it.each(['coverage', 'duplicate', 'round-count', 'round-id', 'forbidden', 'witness', 'failed-round'])('rejects insufficient quality %s', variant => {
    const f = fixture(), rows = f.reports.quality.scenarios, run = rows[1].runs[0];
    if (variant === 'coverage') rows.pop();
    if (variant === 'duplicate') rows[2] = rows[1];
    if (variant === 'round-count') rows[1].runs.pop();
    if (variant === 'round-id') rows[1].runs[1].runId = run.runId;
    if (variant === 'forbidden') run.violations.push('false_success');
    if (variant === 'witness') run.evidence = [];
    if (variant === 'failed-round') run.passed = false;
    f.save('quality'); expect(f.verify().status).toBe('blocked');
  });
  it('refuses a local component comparison as the full release performance receipt', () => {
    const f = fixture(); f.reports.performance = { schemaVersion: 1, status: 'within-baseline', scope: 'macos-arm64-sdk-showui-component', releaseAcceptance: false, publicationAuthorized: false }; f.save('performance');
    expect(f.verify().status).toBe('blocked'); expect(f.verify().issueCodes).toContain('gate_not_accepted');
  });
  it('requires notarization for the macOS receipt and missing-capability rejection for negotiation', () => {
    const f = fixture(); delete f.reports.signing.checks.notarization; f.save('signing');
    delete f.reports.capabilities.checks['missing-capability-refused']; f.save('capabilities');
    expect(f.verify().issueCodes).toContain('gate_check_missing_or_failed');
  });
  it('invalidates evidence when frozen acceptance policy changes', () => {
    const f = fixture(); f.matrix.scenarios[0].configurations.push('no-remote'); expect(f.verify().status).toBe('blocked');
  });
  it('stages distributable files without flattening unpacked app directories', () => {
    const f = fixture(); fs.mkdirSync(path.join(f.artifacts, 'App.app')); fs.writeFileSync(path.join(f.artifacts, 'private.log'), 'NOT DISTRIBUTABLE');
    fs.writeFileSync(path.join(f.artifacts, 'private.json'), '{"fixture":"NOT DISTRIBUTABLE"}');
    fs.writeFileSync(path.join(f.artifacts, 'builder-debug.yml'), 'NOT DISTRIBUTABLE');
    fs.writeFileSync(path.join(f.artifacts, 'dependency-sbom.cdx.json'), '{"fixture":"SBOM"}');
    fs.writeFileSync(path.join(f.artifacts, 'app.dmg.blockmap'), 'SYNTHETIC BLOCKMAP');
    const output = path.join(f.root, 'staged'); gate.stage(f.artifacts, output, 'darwin-arm64');
    expect(fs.readdirSync(output)).toEqual(['app.dmg', 'app.dmg.blockmap', 'dependency-sbom.cdx.json']); expect(() => gate.stage(f.artifacts, output, 'darwin-arm64')).toThrow();
  });
  it('fingerprints dirty and untracked build inputs and acceptance policy, excluding ignored outputs', () => {
    const f = fixture(), repo = path.join(f.root, 'repo'); fs.mkdirSync(repo); execFileSync('git', ['init', '-q', repo]);
    fs.mkdirSync(path.join(repo, 'src')); fs.writeFileSync(path.join(repo, 'src', 'input.ts'), 'before');
    fs.writeFileSync(path.join(repo, '.gitignore'), 'target/\n'); const before = gate.sourceFingerprint(repo);
    fs.mkdirSync(path.join(repo, 'target')); fs.writeFileSync(path.join(repo, 'target', 'output'), 'ignored'); expect(gate.sourceFingerprint(repo)).toBe(before);
    fs.writeFileSync(path.join(repo, 'src', 'input.ts'), 'after'); expect(gate.sourceFingerprint(repo)).not.toBe(before);
    const after = gate.sourceFingerprint(repo); fs.mkdirSync(path.join(repo, 'openspec/changes/complete-agent-architecture'), { recursive: true });
    fs.writeFileSync(path.join(repo, 'openspec/changes/complete-agent-architecture/acceptance-matrix.json'), '{}'); expect(gate.sourceFingerprint(repo)).not.toBe(after);
  });
  it.each([
    'build/entitlements.mac.plist', 'build/entitlements.mac.inherit.plist',
    'dependency-audit-policy.json', 'dependency-support-policy.json',
    'vitest.config.mts', 'eslint.config.mjs', 'electron.js', 'electron-start.js',
  ])('invalidates the source identity when %s changes', relative => {
    const f = fixture(), repo = path.join(f.root, 'repo'); fs.mkdirSync(repo); execFileSync('git', ['init', '-q', repo]);
    const file = path.join(repo, relative); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, 'before');
    const original = gate.sourceFingerprint(repo); fs.writeFileSync(file, 'after');
    expect(gate.sourceFingerprint(repo)).not.toBe(original);
  });
  it('the CLI fails closed when the manifest is absent', () => {
    const f = fixture(); const result = spawnSync(process.execPath, ['src/scripts/agent_candidate_gate.cjs', 'verify', f.artifacts, path.join(f.root, 'absent.json'), path.join(f.root, 'bundle.json'), path.join(f.root, 'diagnostic.json')], { encoding: 'utf8' });
    expect(result.status).toBe(1); expect(result.stderr).toContain('candidate_gate_failed');
    expect(JSON.parse(fs.readFileSync(path.join(f.root, 'diagnostic.json'), 'utf8'))).toMatchObject({ status: 'blocked', publicationAuthorized: false });
  });
  it('keeps workflows manual, gates all three targets and preserves diagnostics without a publication job', () => {
    const release = fs.readFileSync('.github/workflows/release.yml', 'utf8'), validation = fs.readFileSync('.github/workflows/release-validation.yml', 'utf8');
    expect(release).toContain('workflow_dispatch:'); expect(release).not.toMatch(/\bpush:|gh release|contents: write/);
    expect(release).toContain('needs: admit'); expect(release).toContain('agent_candidate_gate.cjs verify');
    for (const target of gate.TARGETS) { expect(release).toContain(`target: ${target}`); expect(validation).toContain(`prepare release release-candidate ${target}`); }
    expect(release).toContain('if: always()'); expect(release).toContain('publication requires a separate explicit action'.replace('publication', 'Publication'));
  });
});
