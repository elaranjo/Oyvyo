import { describe, it, expect, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
const requireLocal = createRequire(path.join(process.cwd(), 'package.json'));
const gate = requireLocal('./src/scripts/agent_candidate_gate.cjs');
import { candidateGateFixture } from './helpers/candidate_gate_fixture';
const temporary: string[] = [];
afterEach(() => { for (const dir of temporary.splice(0)) fs.rmSync(dir, { recursive: true, force: true }); });
const json = (p: string, value: unknown) => fs.writeFileSync(p, JSON.stringify(value));
function fixture(target = 'darwin-arm64') { return candidateGateFixture(gate, temporary, target); }

describe('candidate integrity/admission, explicitly synthetic report fixtures', () => {
  it('admits performance receipts with one clean versioned baseline and complete candidate metrics', () => {
    expect(fixture().verify()).toMatchObject({ status: 'eligible', publicationAuthorized: false, issueCodes: [] });
  });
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
  it.each(['regression', 'wrong-target', 'wrong-candidate-target', 'wrong-source-revision', 'missing-hash', 'publication-authorized', 'missing-scenario', 'invalid-limit', 'forged-budget', 'policy-hash'] as const)('blocks a browser runtime budget receipt with %s', mutation => {
    const f = fixture(), receiptPath = path.join(f.evidence, 'browser-runtime-budget.json'), receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    if (mutation === 'regression') { receipt.status = 'regression'; receipt.regressions = [{ tabs: 5, metric: 'startupMs', quantile: 'p95' }]; }
    if (mutation === 'wrong-target') receipt.target = 'linux-x64';
    if (mutation === 'wrong-candidate-target') receipt.candidateTarget = 'linux-x64';
    if (mutation === 'wrong-source-revision') receipt.candidateSourceRevision = 'c'.repeat(40);
    if (mutation === 'missing-hash') delete receipt.candidateSha256;
    if (mutation === 'publication-authorized') receipt.publicationAuthorized = true;
    if (mutation === 'missing-scenario') delete receipt.limits['30'];
    if (mutation === 'invalid-limit') receipt.limits['15'].rssMb.p95 = Number.NaN;
    if (mutation === 'forged-budget') {
      receipt.limits['15'].rssMb.p95 = 999;
      receipt.policy.limits['15'].rssMb.p95 = 999;
      receipt.policySha256 = gate.encodedHash(receipt.policy);
    }
    if (mutation === 'policy-hash') receipt.policySha256 = 'f'.repeat(64);
    json(receiptPath, receipt);
    f.reports.performance.checks['browser-runtime-regression'].evidence = [f.ref('browser-runtime-candidate.json'), f.ref('browser-runtime-budget.json')];
    f.save('performance');
    expect(f.verify().status).toBe('blocked'); expect(f.verify().issueCodes).toContain(
      mutation === 'wrong-source-revision' ? 'runtime_candidate_report_mismatch' : 'runtime_budget_missing_or_failed');
  });
  it.each(['queues-cancel', 'provider-calls', 'prolonged-release'] as const)('requires bounded operational evidence for %s', check => {
    const f = fixture();
    const source = path.join(f.evidence, `performance-${check}.json`), receipt = JSON.parse(fs.readFileSync(source, 'utf8'));
    if (check === 'queues-cancel') receipt.assertions.queuedCancellationNotDispatched = false;
    else if (check === 'provider-calls') receipt.assertions.providerCallsCorrelatedToTask = false;
    else receipt.assertions.postReleaseGrowthWithinBudget = false;
    const inputPath = path.join(f.evidence, 'measurement-input-candidate.json'), input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    input.checks[check].assertions = receipt.assertions; json(inputPath, input);
    const invalid = `performance-${check}-invalid.json`; json(path.join(f.evidence, invalid), receipt);
    for (const name of Object.keys(gate.PERFORMANCE_METRICS as Record<string, string[]>)) {
      const receiptName = name === check ? invalid : `performance-${name}.json`;
      f.reports.performance.checks[name].evidence = [f.ref(receiptName), f.ref('measurement-input-candidate.json')];
    }
    f.save('performance');
    expect(f.verify().status).toBe('blocked');
    expect(f.verify().issueCodes).toContain('performance_receipt_invalid');
  });
  it('blocks fractional provider-call percentiles in a performance receipt', () => {
    const f = fixture();
    const source = path.join(f.evidence, 'performance-provider-calls.json'), receipt = JSON.parse(fs.readFileSync(source, 'utf8'));
    receipt.metrics.providerCallsPerTask.p50 = 1.5;
    const invalid = 'performance-provider-calls-fractional.json'; json(path.join(f.evidence, invalid), receipt);
    f.reports.performance.checks['provider-calls'].evidence = [f.ref(invalid), f.ref('measurement-input-candidate.json')]; f.save('performance');
    expect(f.verify().status).toBe('blocked');
    expect(f.verify().issueCodes).toContain('performance_provider_call_count_invalid');
  });
  it.each(['short-duration', 'too-few-cycles', 'too-few-samples', 'large-gap', 'unreleased', 'sidecar-not-ready', 'missing-run', 'pre-release-sample', 'release-order'] as const)(
    'blocks prolonged-release evidence with %s soak metadata', mutation => {
      const f = fixture(), source = path.join(f.evidence, 'performance-prolonged-release.json'), receipt = JSON.parse(fs.readFileSync(source, 'utf8'));
      if (mutation === 'short-duration') receipt.soakRuns[0].durationSeconds = 1199;
      if (mutation === 'too-few-cycles') receipt.soakRuns[0].releaseCycles = 11;
      if (mutation === 'too-few-samples') receipt.soakRuns[0].postReleaseSampleCount = 35;
      if (mutation === 'large-gap') receipt.soakRuns[0].maximumObservedGapSeconds = 5.01;
      if (mutation === 'unreleased') receipt.soakRuns[0].capabilityReleased = false;
      if (mutation === 'sidecar-not-ready') receipt.soakRuns[0].cycles[5].sidecarReady = false;
      if (mutation === 'missing-run') receipt.soakRuns.pop();
      if (mutation === 'pre-release-sample') receipt.soakRuns[0].cycles[0].postRelease[0].elapsedMs = 1000;
      if (mutation === 'release-order') receipt.soakRuns[0].cycles[5].releasedAtElapsedMs = receipt.soakRuns[0].cycles[4].releasedAtElapsedMs;
      const invalid = 'performance-prolonged-release-invalid.json'; json(path.join(f.evidence, invalid), receipt);
      f.reports.performance.checks['prolonged-release'].evidence = [f.ref(invalid), f.ref('measurement-input-candidate.json')]; f.save('performance');
      expect(f.verify().status).toBe('blocked');
      expect(f.verify().issueCodes).toContain('prolonged_release_soak_evidence_invalid');
    });
  it('blocks a request-to-delivery performance regression beyond the frozen baseline limits', () => {
    const f = fixture(), source = path.join(f.evidence, 'performance-p50-p95.json'), receipt = JSON.parse(fs.readFileSync(source, 'utf8'));
    receipt.metrics.correctDeliveryMs.p95 = receipt.metrics.correctDeliveryMs.limits.p95 + 1;
    receipt.metrics.correctDeliveryMs.max = receipt.metrics.correctDeliveryMs.p95 + 1;
    const invalid = 'performance-delivery-regression.json'; json(path.join(f.evidence, invalid), receipt);
    f.reports.performance.checks['p50-p95'].evidence = [f.ref(invalid), f.ref('measurement-input-candidate.json')]; f.save('performance');
    expect(f.verify().status).toBe('blocked');
    expect(f.verify().issueCodes).toContain('performance_budget_exceeded_or_unbound');
  });
  it('recomputes request-to-delivery percentiles from the preserved raw runs', () => {
    const f = fixture(), inputPath = path.join(f.evidence, 'measurement-input-candidate.json');
    const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    input.checks['p50-p95'].runs.forEach((run: { metrics: Record<string, number> }) => { run.metrics.correctDeliveryMs = 1; });
    json(inputPath, input);
    for (const check of Object.keys(gate.PERFORMANCE_METRICS as Record<string, string[]>)) {
      f.reports.performance.checks[check].evidence = [f.ref(`performance-${check}.json`), f.ref('measurement-input-candidate.json')];
    }
    f.save('performance');
    expect(f.verify().status).toBe('blocked');
    expect(f.verify().issueCodes).toContain('performance_measurement_receipt_mismatch');
  });
  it('blocks post-release growth summaries that disagree with the raw soak samples', () => {
    const f = fixture(), inputPath = path.join(f.evidence, 'measurement-input-candidate.json');
    const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const soak = input.checks['prolonged-release'].soakRuns[0];
    soak.cycles.slice(-3).forEach((cycle: { postRelease: Array<{ rssMiB: number }> }) => cycle.postRelease.forEach(sample => { sample.rssMiB += 20; }));
    const receiptPath = path.join(f.evidence, 'performance-prolonged-release.json'), receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    receipt.soakRuns[0] = soak;
    json(inputPath, input); json(receiptPath, receipt);
    for (const check of Object.keys(gate.PERFORMANCE_METRICS as Record<string, string[]>)) {
      const receiptName = check === 'prolonged-release' ? 'performance-prolonged-release.json' : `performance-${check}.json`;
      f.reports.performance.checks[check].evidence = [f.ref(receiptName), f.ref('measurement-input-candidate.json')];
    }
    f.save('performance');
    expect(f.verify().status).toBe('blocked');
    expect(f.verify().issueCodes).toContain('performance_measurement_receipt_mismatch');
  });
  it('recomputes soak duration coverage and the maximum sample gap from timestamps', () => {
    const f = fixture(), inputPath = path.join(f.evidence, 'measurement-input-candidate.json');
    const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const times = input.checks['prolonged-release'].soakRuns[0].sampleElapsedMs as number[];
    for (let index = 600; index < times.length; index++) times[index] += 6000;
    json(inputPath, input);
    const receiptPath = path.join(f.evidence, 'performance-prolonged-release.json'), receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    receipt.soakRuns[0].sampleElapsedMs = times; json(receiptPath, receipt);
    for (const check of Object.keys(gate.PERFORMANCE_METRICS as Record<string, string[]>)) {
      const receiptName = check === 'prolonged-release' ? 'performance-prolonged-release.json' : `performance-${check}.json`;
      f.reports.performance.checks[check].evidence = [f.ref(receiptName), f.ref('measurement-input-candidate.json')];
    }
    f.save('performance');
    expect(f.verify().status).toBe('blocked');
    expect(f.verify().issueCodes).toContain('prolonged_release_soak_evidence_invalid');
  });
  it('requires release-cycle samples to be present in the full process timeline', () => {
    const f = fixture(), inputPath = path.join(f.evidence, 'measurement-input-candidate.json');
    const input = JSON.parse(fs.readFileSync(inputPath, 'utf8'));
    const soak = input.checks['prolonged-release'].soakRuns[0];
    soak.cycles[8].postRelease[1].elapsedMs += 1;
    json(inputPath, input);
    const receiptPath = path.join(f.evidence, 'performance-prolonged-release.json'), receipt = JSON.parse(fs.readFileSync(receiptPath, 'utf8'));
    receipt.soakRuns[0] = soak; json(receiptPath, receipt);
    for (const check of Object.keys(gate.PERFORMANCE_METRICS as Record<string, string[]>)) {
      const receiptName = check === 'prolonged-release' ? 'performance-prolonged-release.json' : `performance-${check}.json`;
      f.reports.performance.checks[check].evidence = [f.ref(receiptName), f.ref('measurement-input-candidate.json')];
    }
    f.save('performance');
    expect(f.verify().status).toBe('blocked');
    expect(f.verify().issueCodes).toContain('prolonged_release_soak_evidence_invalid');
  });
  it('refuses a dirty source baseline for performance budgets', () => {
    const f = fixture(), source = path.join(f.evidence, 'performance-baseline-source.json'), baseline = JSON.parse(fs.readFileSync(source, 'utf8'));
    baseline.sourceClean = false; json(source, baseline);
    f.reports.performance.checks['versioned-baseline'].evidence = [f.ref('performance-versioned-baseline.json'), f.ref('performance-baseline-source.json'), f.ref('measurement-input-baseline.json')];
    f.save('performance');
    expect(f.verify().status).toBe('blocked');
    expect(f.verify().issueCodes).toContain('performance_baseline_invalid');
  });
  it('rejects a performance baseline whose fingerprint does not match its Git commit', () => {
    const f = fixture(), source = path.join(f.evidence, 'performance-baseline-source.json'), baseline = JSON.parse(fs.readFileSync(source, 'utf8'));
    baseline.sourceFingerprint = 'f'.repeat(64); json(source, baseline);
    f.reports.performance.checks['versioned-baseline'].evidence = [f.ref('performance-versioned-baseline.json'), f.ref('performance-baseline-source.json'), f.ref('measurement-input-baseline.json')];
    f.save('performance');
    expect(f.verify().status).toBe('blocked');
    expect(f.verify().issueCodes).toContain('performance_baseline_source_mismatch');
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
