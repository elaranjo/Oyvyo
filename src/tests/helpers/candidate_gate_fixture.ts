import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';

const json = (p: string, value: unknown) => fs.writeFileSync(p, JSON.stringify(value));

export function candidateGateFixture(gate: any, temporary: string[], target = 'darwin-arm64') {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-candidate-unit-')); temporary.push(root);
  const artifacts = path.join(root, 'artifacts'), evidence = path.join(root, 'evidence');
  fs.mkdirSync(artifacts); fs.mkdirSync(evidence);
  fs.writeFileSync(path.join(artifacts, 'app.dmg'), 'SYNTHETIC INSTALLER');
  const identity = { target, revision: 'a'.repeat(40), sourceFingerprint: 'b'.repeat(64) };
  const manifest = gate.freeze(artifacts, identity), candidateId = gate.encodedHash(manifest);
  const manifestFile = path.join(root, 'manifest.json'), bundleFile = path.join(root, 'bundle.json');
  json(manifestFile, manifest);
  const matrix = { scenarios: [{ id: 'fixture:01', configurations: ['contract', 'local-real', 'multimodal-real'], minimumIndependentRealRuns: 3 }] };
  const ref = (name: string) => ({ path: `evidence/${name}`, sha256: gate.digestFile(path.join(evidence, name)) });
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
  function save(name: string) { json(path.join(evidence, name + '.json'), reports[name]); bundle.gates[name] = ref(name + '.json'); json(bundleFile, bundle); }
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
  return { root, artifacts, evidence, identity, manifest, manifestFile, bundleFile, reports, bundle, matrix, save, ref,
    sourceRepository, baselineRevision,
    verify: () => gate.verify(artifacts, manifest, bundle, root, identity, matrix, sourceRepository),
    verifyRelease: (attest?: unknown, identityReader: () => unknown = () => identity) =>
      gate.verifyRelease(artifacts, manifestFile, bundleFile, identityReader, () => matrix, attest, sourceRepository) };
}
