import { afterEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const gate = require('../scripts/agent_candidate_gate.cjs') as {
  TARGETS: string[];
  PERFORMANCE_METRICS: Record<string, string[]>;
  PROLONGED_RELEASE_POLICY: { minimumDurationSeconds: number; minimumReleaseCycles: number; minimumSamples: number; minimumPostReleaseSamples: number; maximumObservedGapSeconds: number };
  digestFile(file: string): string;
  sourceFingerprint(repository: string): string;
  sourceFingerprintAtRevision(repository: string, revision: string): string;
  encodedHash(value: unknown): string;
  derivedPerformanceLimits(metric: { p50: number; p95: number; max: number; stddev: number }): { p50: number; p95: number; max: number };
  verifyPerformanceChecks(root: string, report: any, manifest: any, identity: any, repository: string): void;
};
const evidence = require('../scripts/agent_performance_evidence.cjs') as {
  METRIC_NAMES: string[];
  nativeTarget(): string;
  validateRuns(runs: Array<{ runId: string; metrics: Record<string, number>; providerRequestSequences?: number[] }>, metricNames: string[], label: string): unknown;
  buildEvidence(input: { repository: string; identity: any; manifest: any; baselineInput: any; candidateInput: any; runtimeRegression: any }): {
    baseline: { sourceFingerprint: string; runIds: string[]; metrics: Record<string, { p50: number; p95: number; max: number; stddev: number }> };
    baselineSha256: string;
    receipts: Record<string, { status: string; baselineSha256: string; assertions: Record<string, boolean>; metrics: Record<string, { limits: { p50: number; p95: number; max: number } }> }>;
    performanceReport: { status: string; checks: Record<string, unknown> };
  };
  writeEvidence(output: string, evidence: any): void;
};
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

const temporary: string[] = [];
function fixture() {
  const repository = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-performance-evidence-'));
  temporary.push(repository);
  fs.mkdirSync(path.join(repository, 'src'), { recursive: true });
  fs.writeFileSync(path.join(repository, 'package.json'), '{"name":"performance-evidence-fixture"}');
  fs.writeFileSync(path.join(repository, 'src', 'fixture.ts'), 'export const candidate = true;');
  execFileSync('git', ['init', '-q', repository]);
  execFileSync('git', ['add', 'package.json', 'src/fixture.ts'], { cwd: repository });
  execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture'], { cwd: repository });
  const revision = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repository, encoding: 'utf8' }).trim();
  const identity = { target: evidence.nativeTarget(), revision, sourceFingerprint: gate.sourceFingerprint(repository) };
  const manifest = { schemaVersion: 1, ...identity, files: [{ name: 'app.zip', bytes: 1, sha256: 'a'.repeat(64) }] };
  const baselineRuns = [0, 1, 2].map(index => ({ runId: `baseline_${index}`, metrics: Object.fromEntries(
    evidence.METRIC_NAMES.map(name => [name, name === 'providerCallsPerTask' ? 2 : 100 + index])), providerRequestSequences: [index + 1, index + 4] }));
  const soakRuns = (runs: Array<{ runId: string }>, growthValues = runs.map(() => 0)) => runs.map(({runId}, runIndex) => ({ runId, durationSeconds: 1200,
    releaseCycles: 12, sampleCount: 1200, sampleElapsedMs: Array.from({ length: 1200 }, (_, index) => index * 1000),
    postReleaseSampleCount: 36, maximumObservedGapSeconds: 1, capabilityReleased: true,
    cycles: Array.from({ length: 12 }, (_, index) => ({ cycle: index + 1, releasedAtElapsedMs: index * 100000 + 4000, releasedWorkers: true, emptyQueues: true, sidecarReady: true,
      postRelease: Array.from({ length: 3 }, (_, sampleIndex) => ({ elapsedMs: index * 100000 + (sampleIndex + 1) * 5000,
        rssMiB: 1000 + (index >= 9 ? growthValues[runIndex] : 0), heapUsedMiB: 20, externalMiB: 10 })) })) }));
  const baselineInput = { target: identity.target, nativeTarget: identity.target, synthetic: false, sourceRevision: revision, hardwareFingerprint: '1'.repeat(64),
    methodologyFingerprint: '2'.repeat(64), runs: baselineRuns, soakPolicy: gate.PROLONGED_RELEASE_POLICY,
    soakRuns: soakRuns(baselineRuns, baselineRuns.map(run => run.metrics.postReleaseGrowthMiB)) };
  const assertions: Record<string, Record<string, boolean>> = {
    'cold-warm': { coldLaunchesCompleted: true, warmLaunchesCompleted: true },
    'p50-p95': { firstFeedbackObserved: true, correctDeliveryObserved: true },
    'provider-calls': { providerCallsCorrelatedToTask: true },
    'cpu-memory': { browserAndSidecarIncluded: true, allSamplesCaptured: true },
    'queues-cancel': { queuedCancellationNotDispatched: true, followingRequestCompleted: true, queueBounded: true },
    'prolonged-release': { soakCompleted: true, capabilityReleased: true, postReleaseGrowthWithinBudget: true },
  };
  const checks = Object.fromEntries(Object.entries(gate.PERFORMANCE_METRICS).map(([check, names]) => {
    const runs = [0, 1, 2].map(index => ({ runId: `candidate_${index}`, metrics: Object.fromEntries(names.map(name => [name,
      name === 'providerCallsPerTask' ? 2 : 101 + index])), ...(check === 'provider-calls' ? { providerRequestSequences: [index + 10, index + 20] } : {}) }));
    return [check, { runs, assertions: assertions[check], ...(check === 'prolonged-release'
      ? { soakRuns: soakRuns(runs, runs.map(run => run.metrics.postReleaseGrowthMiB)) } : {}) }];
  }));
  const candidateInput = { target: identity.target, nativeTarget: identity.target, synthetic: false, hardwareFingerprint: baselineInput.hardwareFingerprint,
    methodologyFingerprint: baselineInput.methodologyFingerprint, checks };
  const runtimePolicy = browserRuntimePolicy(identity.target, 'a'.repeat(64));
  const [runtimePlatform, runtimeArchitecture] = identity.target.split('-');
  const candidateArtifact = { appAsarSha256: 'c'.repeat(64), asarSha256: 'c'.repeat(64), executableSha256: 'd'.repeat(64), sidecarSha256: 'e'.repeat(64) };
  const runtimeCandidate = { schemaVersion: 2, sourceRevision: identity.revision, sourceDirty: false,
    platform: runtimePlatform, architecture: runtimeArchitecture, candidate: candidateArtifact,
    packagedAsarSha256: candidateArtifact.appAsarSha256, packagedExecutableSha256: candidateArtifact.executableSha256,
    operatingSystem: { name: 'macOS', version: 'fixture' }, osRelease: 'fixture', cpuModel: 'fixture', cpuLogicalCores: 1,
    memoryTotalMb: 1024, browserBuild: { product: 'fixture', protocolVersion: 'fixture' }, methodology: { fixture: true },
    repetitions: 3, scenarios: [5, 15, 30].map(tabs => ({ tabs, ...Object.fromEntries(browserRuntimeMetrics.map(metric =>
      [metric, { samples: 3, p50: 1, p95: 2, max: 3, stddev: 0.5 }])) })) };
  const runtimeCandidateBytes = Buffer.from(JSON.stringify(runtimeCandidate));
  const runtimeRegression: any = { schemaVersion: 1, status: 'within-budget', regressions: [], baselineSha256: runtimePolicy.baselineSha256,
    candidateSha256: require('node:crypto').createHash('sha256').update(runtimeCandidateBytes).digest('hex'),
    target: identity.target, candidateTarget: identity.target, candidateSourceRevision: identity.revision,
    candidateArtifact,
    policySha256: gate.encodedHash(runtimePolicy), policy: runtimePolicy,
    margin: runtimePolicy.margin, limits: runtimePolicy.limits,
    publicationAuthorized: false, releaseAcceptance: false, scope: 'packaged-browser-runtime-native', notes: runtimePolicy.limitations };
  return { repository, identity, manifest, baselineInput, candidateInput, runtimeCandidate, runtimeCandidateBytes, runtimeRegression };
}

afterEach(() => { for (const folder of temporary.splice(0)) fs.rmSync(folder, { recursive: true, force: true }); });

describe('agent performance evidence producer', () => {
  it('derives native target from the actual producer host instead of trusting measurement labels', () => {
    const input = fixture();
    const foreignTarget = gate.TARGETS.find(target => target !== evidence.nativeTarget())!;
    input.identity.target = foreignTarget;
    input.manifest.target = foreignTarget;
    input.baselineInput.target = foreignTarget;
    input.baselineInput.nativeTarget = foreignTarget;
    input.candidateInput.target = foreignTarget;
    input.candidateInput.nativeTarget = foreignTarget;
    input.runtimeRegression.target = foreignTarget;
    expect(() => evidence.buildEvidence(input)).toThrow('measurement_host_target_mismatch');
  });

  it('rejects fractional logical provider-call counts', () => {
    expect(() => evidence.validateRuns([
      { runId: 'run_1', metrics: { providerCallsPerTask: 1.5 }, providerRequestSequences: [1, 2] },
      { runId: 'run_2', metrics: { providerCallsPerTask: 2 }, providerRequestSequences: [3, 4] },
      { runId: 'run_3', metrics: { providerCallsPerTask: 3 }, providerRequestSequences: [5, 6, 7] },
    ], ['providerCallsPerTask'], 'provider_calls')).toThrow('provider_calls_metric_invalid');
  });

  it('rejects provider-call totals that do not match unique request sequences', () => {
    expect(() => evidence.validateRuns([
      { runId: 'run_1', metrics: { providerCallsPerTask: 2 }, providerRequestSequences: [1] },
      { runId: 'run_2', metrics: { providerCallsPerTask: 2 }, providerRequestSequences: [2, 3] },
      { runId: 'run_3', metrics: { providerCallsPerTask: 2 }, providerRequestSequences: [4, 5] },
    ], ['providerCallsPerTask'], 'provider_calls')).toThrow('provider_calls_provider_sequence_count_mismatch');
  });

  it('binds baseline and native measurements to the candidate and derives budgets from baseline samples', () => {
    const input = fixture();
    const result = evidence.buildEvidence(input);
    expect(result.baseline.sourceFingerprint).toBe(gate.sourceFingerprintAtRevision(input.repository, input.identity.revision));
    expect(result.baseline.runIds).toEqual(['baseline_0', 'baseline_1', 'baseline_2']);
    expect(result.receipts['performance-cold-warm.json'].status).toBe('passed');
    expect(result.receipts['performance-queues-cancel.json'].baselineSha256).toBe(result.baselineSha256);
    expect(result.receipts['performance-prolonged-release.json'].metrics.postReleaseGrowthMiB.limits)
      .toEqual(gate.derivedPerformanceLimits(result.baseline.metrics.postReleaseGrowthMiB));
    expect(Object.keys(result.receipts)).toHaveLength(7);
    expect(result.performanceReport.status).toBe('passed');
    expect(Object.keys(result.performanceReport.checks)).toEqual(expect.arrayContaining([...Object.keys(gate.PERFORMANCE_METRICS), 'versioned-baseline', 'browser-runtime-regression']));
    const output = path.join(input.repository, 'admission-evidence');
    evidence.writeEvidence(output, result);
    expect(() => gate.verifyPerformanceChecks(output, result.performanceReport, input.manifest, input.identity, input.repository)).not.toThrow();
  });

  it('keeps a measured regression as a failed receipt instead of normalizing it into a pass', () => {
    const input = fixture();
    const runs = input.candidateInput.checks['prolonged-release'].runs as Array<{ runId: string; metrics: Record<string, number>; providerRequestSequences?: number[] }>;
    runs[2].metrics.postReleaseGrowthMiB = 1000;
    const soak = input.candidateInput.checks['prolonged-release'].soakRuns?.[2];
    if (!soak) throw new Error('Expected the third prolonged-release soak fixture.');
    soak.cycles.slice(-3).forEach((cycle: { postRelease: Array<{ rssMiB: number }> }) => cycle.postRelease.forEach(sample => { sample.rssMiB += 897; }));
    const result = evidence.buildEvidence(input);
    expect(result.receipts['performance-prolonged-release.json'].status).toBe('failed');
    expect(result.receipts['performance-cold-warm.json'].status).toBe('passed');
    expect(result.performanceReport.status).toBe('failed');
  });

  it('rejects a candidate whose recorded source fingerprint does not match the worktree', () => {
    const input = fixture();
    fs.appendFileSync(path.join(input.repository, 'src', 'fixture.ts'), '\nexport const dirty = true;\n');
    expect(() => evidence.buildEvidence(input)).toThrow('candidate_source_fingerprint_mismatch');
  });

  it('rejects reusing a baseline run ID for candidate measurements', () => {
    const input = fixture();
    input.candidateInput.checks['cold-warm'].runs[0].runId = input.baselineInput.runs[0].runId;
    expect(() => evidence.buildEvidence(input)).toThrow('cold_warm_run_ids_overlap_baseline');
  });

  it('rejects synthetic baseline input and a failed browser runtime regression', () => {
    const input = fixture();
    input.baselineInput.synthetic = true;
    expect(() => evidence.buildEvidence(input)).toThrow('baseline_input_invalid');
    input.baselineInput.synthetic = false;
    input.runtimeRegression.status = 'regression';
    const browserLimit = input.runtimeRegression.limits['5'].rssMb.p95;
    input.runtimeRegression.regressions = [{ tabs: 5, metric: 'rssMb', quantile: 'p95', measured: browserLimit + 1, limit: browserLimit }];
    const result = evidence.buildEvidence(input);
    expect(result.performanceReport.status).toBe('failed');
    expect(result.performanceReport.checks['browser-runtime-regression']).toMatchObject({ passed: false });
  });

  it('rejects an incomplete browser runtime limit matrix', () => {
    const input = fixture();
    delete input.runtimeRegression.limits['30'];
    expect(() => evidence.buildEvidence(input)).toThrow('browser_runtime_regression_invalid');
  });

  it('rejects rehashed browser runtime limits that do not follow the recorded baseline metrics', () => {
    const input = fixture();
    input.runtimeRegression.limits['5'].startupMs.p95 = 999;
    input.runtimeRegression.policy.limits['5'].startupMs.p95 = 999;
    input.runtimeRegression.policySha256 = gate.encodedHash(input.runtimeRegression.policy);
    expect(() => evidence.buildEvidence(input)).toThrow('browser_runtime_regression_invalid');
  });

  it.each(['short-duration', 'too-few-cycles', 'too-few-samples', 'large-gap', 'unreleased'] as const)(
    'rejects incomplete or failed prolonged-release evidence: %s', mutation => {
      const input = fixture();
      const row = input.candidateInput.checks['prolonged-release'] as any;
      if (mutation === 'short-duration') row.soakRuns[0].durationSeconds = 1199;
      if (mutation === 'too-few-cycles') row.soakRuns[0].releaseCycles = 11;
      if (mutation === 'too-few-samples') row.soakRuns[0].postReleaseSampleCount = 35;
      if (mutation === 'large-gap') row.soakRuns[0].maximumObservedGapSeconds = 5.01;
      if (mutation === 'unreleased') row.soakRuns[0].capabilityReleased = false;
      expect(() => evidence.buildEvidence(input)).toThrow('prolonged_release_soak_evidence_invalid');
    });

  it('preserves a failed operational assertion in a blocked performance report', () => {
    const input = fixture();
    input.candidateInput.checks['queues-cancel'].assertions.queuedCancellationNotDispatched = false;
    const result = evidence.buildEvidence(input);
    expect(result.receipts['performance-queues-cancel.json'].status).toBe('failed');
    expect(result.receipts['performance-queues-cancel.json'].assertions.queuedCancellationNotDispatched).toBe(false);
    expect(result.performanceReport.checks['queues-cancel']).toMatchObject({ passed: false });
    expect(result.performanceReport.status).toBe('failed');
    const output = path.join(input.repository, 'failed-evidence');
    evidence.writeEvidence(output, result);
    expect(() => gate.verifyPerformanceChecks(output, result.performanceReport, input.manifest, input.identity, input.repository))
      .toThrow('performance_receipt_invalid');
  });

  it('writes a performance report whose evidence references resolve to the generated files', () => {
    const input = fixture(), result = evidence.buildEvidence(input);
    const output = path.join(input.repository, 'evidence-out');
    evidence.writeEvidence(output, result);
    const report = JSON.parse(fs.readFileSync(path.join(output, 'performance.json'), 'utf8'));
    expect(report).toEqual(result.performanceReport);
    for (const row of Object.values(report.checks) as Array<{ evidence: Array<{ path: string; sha256: string }> }>) {
      for (const reference of row.evidence) expect(gate.digestFile(path.join(output, reference.path))).toBe(reference.sha256);
    }
  });
});
