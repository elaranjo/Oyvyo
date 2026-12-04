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
  const hardwareFingerprint = '1'.repeat(64), methodologyFingerprint = '2'.repeat(64);
  const metricNames = [...new Set(Object.values(gate.PERFORMANCE_METRICS as Record<string, string[]>).flat())];
const summarizeSamples = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b), mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  return { samples: sorted.length, p50: sorted[Math.ceil(sorted.length * 0.5) - 1], p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    max: sorted.at(-1), stddev: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length) };
};
const measurementRuns = (runIds: string[], names: string[], values: number[]) => runIds.map((runId, index) => {
  const metrics = Object.fromEntries(names.map(name => [name, name === 'providerCallsPerTask' ? index + 2 : values[index]]));
  return { runId, metrics, ...(names.includes('providerCallsPerTask')
    ? { providerRequestSequences: Array.from({ length: index + 2 }, (_, sequence) => index * 100 + sequence + 1) } : {}) };
});
const browserRuntimeMetrics = ['startupMs', 'tabOpenMs', 'tabSwitchMs', 'tabCloseMs', 'rssMb', 'cpuPercent', 'openHandles'];
const browserRuntimePolicy = (target: string, baselineSha256: string) => {
  const baselineMetrics = Object.fromEntries(['5', '15', '30'].map(tabs => [tabs,
    Object.fromEntries(browserRuntimeMetrics.map(metric => [metric, { samples: 3, p50: 1, p95: 2, max: 3, stddev: 0.5 }]))]));
  const margin = { baselineFraction: 0.20, populationStddevMultiple: 3 };
  const limits = Object.fromEntries(['5', '15', '30'].map(tabs => [tabs,
    Object.fromEntries(browserRuntimeMetrics.map(metric => [metric, { p50: 2.5, p95: 3.5, max: 4.5 }]))]));
  return { schemaVersion: 1, scope: 'packaged-browser-runtime-native', baselineSha256, target,
    host: { operatingSystem: { name: 'macOS', version: 'fixture' }, osRelease: 'fixture', cpuModel: 'fixture', cpuLogicalCores: 1, memoryTotalMb: 1024 },
    browserBuild: { product: 'fixture', protocolVersion: 'fixture' }, methodology: { fixture: true }, margin,
    baselineMetrics, limits, limitations: ['Synthetic contract fixture only.'] };
};
  const baselineRunIds = ['base_1', 'base_2', 'base_3'];
  const baselineRuns = measurementRuns(baselineRunIds, metricNames, [100, 120, 140]);
  const baselineStats = Object.fromEntries(metricNames.map(name => [name, summarizeSamples(baselineRuns.map(run => run.metrics[name]))]));
  const margin = gate.PERFORMANCE_MARGIN;
  const soakPolicy = gate.PROLONGED_RELEASE_POLICY;
  const soakRuns = (runIds: string[], growthValues = runIds.map(() => 0)) => runIds.map((runId, runIndex) => ({ runId, durationSeconds: 1200, releaseCycles: 12,
    sampleCount: 1200, sampleElapsedMs: Array.from({ length: 1200 }, (_, index) => index * 1000), postReleaseSampleCount: 36, maximumObservedGapSeconds: 1, capabilityReleased: true,
    cycles: Array.from({ length: 12 }, (_, index) => ({ cycle: index + 1, releasedAtElapsedMs: index * 100000 + 4000, releasedWorkers: true, emptyQueues: true, sidecarReady: true,
      postRelease: Array.from({ length: 3 }, (_, sampleIndex) => ({ elapsedMs: index * 100000 + (sampleIndex + 1) * 5000,
        rssMiB: 1000 + (index >= 9 ? growthValues[runIndex] : 0), heapUsedMiB: 20, externalMiB: 10 })) })) }));
  const sourceRepository = path.join(root, 'baseline-source'); fs.mkdirSync(path.join(sourceRepository, 'src'), { recursive: true });
  fs.writeFileSync(path.join(sourceRepository, 'package.json'), '{"name":"baseline-fixture"}');
  fs.writeFileSync(path.join(sourceRepository, 'src', 'index.ts'), 'export const baseline = true;');
  execFileSync('git', ['init', '-q', sourceRepository]);
  execFileSync('git', ['add', 'package.json', 'src/index.ts'], { cwd: sourceRepository });
  execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'baseline'], { cwd: sourceRepository });
  const baselineRevision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: sourceRepository, encoding: 'utf8' }).trim();
  const baselineSource = { schemaVersion: 1, gate: 'performance-baseline', target, sourceRevision: baselineRevision,
    sourceFingerprint: gate.sourceFingerprintAtRevision(sourceRepository, baselineRevision), sourceClean: true, hardwareFingerprint, methodologyFingerprint,
    runIds: baselineRunIds, margin, metrics: baselineStats, soakPolicy, soakRuns: soakRuns(baselineRunIds, baselineRuns.map(run => run.metrics.postReleaseGrowthMiB)) };
  json(path.join(evidence, 'performance-baseline-source.json'), baselineSource);
  const baselineInput = { target, nativeTarget: target, synthetic: false, sourceRevision: baselineRevision, hardwareFingerprint,
    methodologyFingerprint, runs: baselineRuns, soakPolicy, soakRuns: baselineSource.soakRuns };
  json(path.join(evidence, 'measurement-input-baseline.json'), baselineInput);
  const baselineSha256 = gate.digestFile(path.join(evidence, 'performance-baseline-source.json'));
  const baselineMetrics = Object.fromEntries(metricNames.map(name => [name, { ...baselineStats[name], limits: gate.derivedPerformanceLimits(baselineStats[name]) }]));
  const performanceReceipt = (check: string, metrics: Record<string, any>, assertions: Record<string, boolean> = { measurementWithinBudget: true }, growthValues?: number[]) => ({
    schemaVersion: 1, gate: 'performance-check', check, candidateId, revision: identity.revision,
    sourceFingerprint: identity.sourceFingerprint, target, nativeTarget: target, status: 'passed', synthetic: false,
    baselineSha256, hardwareFingerprint, methodologyFingerprint, runIds: check === 'versioned-baseline' ? baselineRunIds : ['candidate_1', 'candidate_2', 'candidate_3'], metrics, assertions,
    ...(check === 'versioned-baseline' || check === 'prolonged-release' ? { soakPolicy,
      soakRuns: check === 'versioned-baseline' ? soakRuns(baselineRunIds, growthValues)
        : soakRuns(['candidate_1','candidate_2','candidate_3'], growthValues) } : {}),
  });
  json(path.join(evidence, 'performance-versioned-baseline.json'), performanceReceipt('versioned-baseline', baselineMetrics, { baselineFrozen: true }, baselineRuns.map(run => run.metrics.postReleaseGrowthMiB)));
  const candidateRunIds = ['candidate_1', 'candidate_2', 'candidate_3'];
  const candidateChecks = Object.fromEntries(Object.entries(gate.PERFORMANCE_METRICS as Record<string, string[]>).map(([check, names]) => {
    const assertions: Record<string, boolean> = check === 'queues-cancel'
      ? { queuedCancellationNotDispatched: true, followingRequestCompleted: true, queueBounded: true }
      : check === 'prolonged-release'
        ? { soakCompleted: true, capabilityReleased: true, postReleaseGrowthWithinBudget: true }
        : check === 'provider-calls'
          ? { providerCallsCorrelatedToTask: true }
          : { measurementWithinBudget: true };
    const runs = measurementRuns(candidateRunIds, names, [110, 130, 150]);
    return [check, { runs, assertions,
      ...(check === 'prolonged-release' ? { soakRuns: soakRuns(candidateRunIds, runs.map(run => run.metrics.postReleaseGrowthMiB)) } : {}) }];
  }));
  json(path.join(evidence, 'measurement-input-candidate.json'), { target, nativeTarget: target, synthetic: false,
    hardwareFingerprint, methodologyFingerprint, checks: candidateChecks });
  for (const [check, names] of Object.entries(gate.PERFORMANCE_METRICS as Record<string, string[]>)) {
    const input = candidateChecks[check];
    const metrics = Object.fromEntries(names.map(name => [name, { ...summarizeSamples(input.runs.map(run => run.metrics[name])),
      limits: gate.derivedPerformanceLimits(baselineStats[name]) }]));
    json(path.join(evidence, `performance-${check}.json`), performanceReceipt(check,
      metrics, input.assertions, input.runs.map(run => run.metrics.postReleaseGrowthMiB)));
  }
  const runtimePolicy = browserRuntimePolicy(target, 'c'.repeat(64));
  const [runtimePlatform, runtimeArchitecture] = target.split('-');
  const runtimeArtifact = { appAsarSha256: 'e'.repeat(64), asarSha256: 'e'.repeat(64), executableSha256: 'f'.repeat(64), sidecarSha256: '1'.repeat(64) };
  const runtimeCandidate = { schemaVersion: 2, sourceRevision: identity.revision, sourceDirty: false,
    platform: runtimePlatform, architecture: runtimeArchitecture, candidate: runtimeArtifact,
    packagedAsarSha256: runtimeArtifact.appAsarSha256, packagedExecutableSha256: runtimeArtifact.executableSha256 };
  json(path.join(evidence, 'browser-runtime-candidate.json'), runtimeCandidate);
  json(path.join(evidence, 'browser-runtime-budget.json'), { schemaVersion: 1, status: 'within-budget', regressions: [],
    baselineSha256: runtimePolicy.baselineSha256, candidateSha256: gate.digestFile(path.join(evidence, 'browser-runtime-candidate.json')),
    target, candidateTarget: target, candidateSourceRevision: identity.revision, candidateArtifact: runtimeArtifact, policySha256: gate.encodedHash(runtimePolicy),
    policy: runtimePolicy, margin: runtimePolicy.margin, limits: runtimePolicy.limits,
    publicationAuthorized: false, releaseAcceptance: false, scope: 'packaged-browser-runtime-native', notes: runtimePolicy.limitations });
  const witness = () => ref('witness.json');
  const runtimeBudget = () => [ref('browser-runtime-candidate.json'), ref('browser-runtime-budget.json')];
  // All reports in this test are synthetic inputs to an admission algorithm.
  // Their claimed flags exercise schema rejection, never real acceptance.
  const reports: Record<string, any> = {};
  const bundle = { schemaVersion: 1, candidateId, matrixSha256: gate.encodedHash(matrix), gates: {} as Record<string, any> };
  function save(name: string) { json(path.join(evidence, name + '.json'), reports[name]); bundle.gates[name] = ref(name + '.json'); }
  for (const [name, checks] of Object.entries(gate.CHECKS) as [string, string[]][]) {
    const required = [...checks, ...(name === 'signing' && target === 'darwin-arm64' ? ['notarization'] : [])];
    reports[name] = { schemaVersion: 1, gate: name, candidateId, ...identity, nativeTarget: target, status: 'passed', synthetic: false,
      checks: Object.fromEntries(required.map(check => [check, { passed: true, evidence: name !== 'performance' ? [witness()]
        : check === 'browser-runtime-regression' ? runtimeBudget()
          : check === 'versioned-baseline' ? [ref('performance-versioned-baseline.json'), ref('performance-baseline-source.json'), ref('measurement-input-baseline.json')]
            : [ref(`performance-${check}.json`), ref('measurement-input-candidate.json')] }])) };
    if (name === 'quality') reports[name].scenarios = matrix.scenarios.flatMap(s => s.configurations.map(configuration => ({
      id: s.id, configuration, runs: Array.from({ length: configuration === 'contract' ? 1 : 3 }, (_, i) => ({ runId: `run_${i}`, passed: true, violations: [], evidence: [witness()] })),
    })));
    save(name);
  }
  return { root, artifacts, evidence, identity, manifest, reports, bundle, matrix, save, ref,
    sourceRepository, baselineRevision,
    verify: () => gate.verify(artifacts, manifest, bundle, evidence, identity, matrix, sourceRepository) };
}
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
