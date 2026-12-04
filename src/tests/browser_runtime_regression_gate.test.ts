import { describe, expect, it } from 'vitest';

const { makePolicy, validateBaseline, compare } = require('../scripts/browser_runtime_regression_gate.cjs') as any;
const fs = require('node:fs') as typeof import('node:fs');
const os = require('node:os') as typeof import('node:os');
const path = require('node:path') as typeof import('node:path');
const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
const yaml = require('js-yaml') as { load(source: string): any };
const SCENARIOS: number[] = [5, 15, 30];
const METRICS: string[] = ['startupMs', 'tabOpenMs', 'tabSwitchMs', 'tabCloseMs', 'rssMb', 'cpuPercent', 'openHandles'];

function report(): any {
  const candidate = { appAsarSha256: 'b'.repeat(64), asarSha256: 'b'.repeat(64), executableSha256: 'c'.repeat(64), sidecarSha256: 'd'.repeat(64) };
  return {
    schemaVersion: 2, generatedAt: '2026-11-30T12:00:00.000Z', sourceRevision: 'a'.repeat(40), sourceDirty: false,
    packagedAsarSha256: 'b'.repeat(64), packagedExecutableSha256: 'c'.repeat(64), candidate,
    platform: 'darwin', architecture: 'arm64', operatingSystem: { name: 'macOS', version: '26.6.2', build: '25G83' },
    osRelease: '25.6.0', cpuModel: 'Synthetic Apple M2', cpuLogicalCores: 10, memoryTotalMb: 16384,
    browserBuild: { product: 'Chrome/156.0', protocolVersion: '1.3' }, repetitions: 3, methodology: { fixture: 'loopback', resourceSampling: 'fixed' },
    scenarios: SCENARIOS.map(tabs => ({ tabs, ...Object.fromEntries(METRICS.map((name, i) => {
      const base = name === 'openHandles' ? 100 + tabs : name === 'rssMb' ? 500 + tabs : name === 'cpuPercent' ? 20 + tabs / 10 : 10 + i + tabs / 10;
      return [name, { samples: name === 'startupMs' ? 3 : 9, p50: base, p95: base * 1.05, max: base * 1.06, stddev: base * 0.01 }];
    })) })),
  };
}
const bytes = (value: unknown) => Buffer.from(JSON.stringify(value));

describe('packaged browser runtime regression budget', () => {
  it('freezes p50, p95, and max budgets from a clean, versioned native baseline', () => {
    const baseline = report();
    const policy = makePolicy(baseline, bytes(baseline));
    expect(policy).toMatchObject({ schemaVersion: 1, scope: 'packaged-browser-runtime-native', target: 'darwin-arm64' });
    expect(policy.limits[5].startupMs.p95).toBeGreaterThan(baseline.scenarios[0].startupMs.p95);
  });

  it('validates the baseline before any native build starts', () => {
    const baseline = report(), baselineBytes = bytes(baseline);
    expect(validateBaseline(baseline, baselineBytes, 'darwin-arm64')).toMatchObject({
      status: 'valid', target: 'darwin-arm64', releaseAcceptance: false, publicationAuthorized: false,
    });
    const dirty = report(); dirty.sourceDirty = true;
    expect(() => validateBaseline(dirty, bytes(dirty), 'darwin-arm64')).toThrow('baseline_source_not_clean');
    expect(() => validateBaseline(baseline, baselineBytes, 'linux-x64')).toThrow('baseline_target_mismatch');
  });

  it('blocks a simulated p95 regression and admits a comparable report within the frozen budget', () => {
    const baseline = report(), baselineBytes = bytes(baseline), policy = makePolicy(baseline, baselineBytes);
    const candidate = report(), candidateBytes = bytes(candidate);
    const within = compare(baseline, baselineBytes, candidate, candidateBytes, policy);
    expect(within).toMatchObject({ status: 'within-budget', releaseAcceptance: false, margin: { baselineFraction: 0.20, populationStddevMultiple: 3 } });
    expect(within).toMatchObject({ candidateTarget: 'darwin-arm64', candidateSourceRevision: candidate.sourceRevision, candidateArtifact: candidate.candidate });
    expect(within.policySha256).toMatch(/^[a-f0-9]{64}$/);
    expect(within.limits[5].startupMs.p95).toBe(policy.limits[5].startupMs.p95);
    candidate.scenarios[0].startupMs.p95 = policy.limits[5].startupMs.p95 + 1;
    candidate.scenarios[0].startupMs.max = candidate.scenarios[0].startupMs.p95 + 1;
    const regressedBytes = bytes(candidate);
    const result = compare(baseline, baselineBytes, candidate, regressedBytes, policy);
    expect(result.status).toBe('regression');
    expect(result.regressions).toContainEqual(expect.objectContaining({ tabs: 5, metric: 'startupMs', quantile: 'p95' }));
  });

  it('blocks a candidate that declares three runs but supplies only one metric sample', () => {
    const baseline = report(), baselineBytes = bytes(baseline), policy = makePolicy(baseline, baselineBytes);
    const candidate = report();
    candidate.scenarios[0].rssMb.samples = 1;
    const result = compare(baseline, baselineBytes, candidate, bytes(candidate), policy);
    expect(result).toMatchObject({ status: 'blocked', issue: 'metric_samples_missing_5_rssmb', releaseAcceptance: false });
  });

  it('blocks comparisons whose repetition count or per-metric sample counts differ from baseline', () => {
    const baseline = report(), baselineBytes = bytes(baseline), policy = makePolicy(baseline, baselineBytes);
    const differentRepetitions = report();
    differentRepetitions.repetitions = 4;
    for (const scenario of differentRepetitions.scenarios) scenario.startupMs.samples = 4;
    expect(compare(baseline, baselineBytes, differentRepetitions, bytes(differentRepetitions), policy))
      .toMatchObject({ status: 'blocked', issue: 'comparison_incompatible_repetitions' });

    const differentSamples = report();
    differentSamples.scenarios[0].tabOpenMs.samples += 1;
    expect(compare(baseline, baselineBytes, differentSamples, bytes(differentSamples), policy))
      .toMatchObject({ status: 'blocked', issue: 'comparison_incompatible_sample_count_5_tabopenms' });
  });

  it('refuses dirty baselines, changed hosts, changed methods, and edited thresholds', () => {
    const baseline = report(), baselineBytes = bytes(baseline), policy = makePolicy(baseline, baselineBytes);
    const dirty = report(); dirty.sourceDirty = true;
    expect(() => makePolicy(dirty, bytes(dirty))).toThrow('source_not_clean');
    const candidate = report(); candidate.cpuModel = 'Different host';
    expect(compare(baseline, baselineBytes, candidate, bytes(candidate), policy)).toMatchObject({ status: 'blocked', issue: 'comparison_incompatible_cpumodel' });
    const changed = { ...policy, limits: { ...policy.limits, 5: { ...policy.limits[5], startupMs: { ...policy.limits[5].startupMs, p95: 1e9 } } } };
    expect(compare(baseline, baselineBytes, report(), bytes(report()), changed)).toMatchObject({ status: 'blocked', issue: 'policy_not_frozen_from_baseline' });
  });

  it('gates the measured signed artifact in every manual native release job before candidate freeze', () => {
    const workflow = yaml.load(fs.readFileSync('.github/workflows/release-validation.yml', 'utf8'));
    for (const [jobName, target] of [['macos-arm64', 'darwin-arm64'], ['windows-x64', 'win32-x64'], ['linux-x64', 'linux-x64']]) {
      const steps = workflow.jobs[jobName].steps;
      const benchmark = steps.findIndex((step: any) => step.name?.startsWith('Measure the exact signed'));
      const gate = steps.findIndex((step: any) => step.name?.includes('runtime budget regression'));
      const preflight = steps.findIndex((step: any) => step.name?.includes('Validate') && step.name?.includes('runtime baseline'));
      const buildTarget = jobName === 'macos-arm64' ? 'mac' : jobName === 'windows-x64' ? 'win' : 'linux';
      const build = steps.findIndex((step: any) => step.run?.includes(`npm run dist:${buildTarget}`));
      const freeze = steps.findIndex((step: any) => step.run?.includes('agent_candidate_gate.cjs prepare'));
      expect(preflight).toBeGreaterThan(-1);
      expect(preflight).toBeLessThan(build);
      expect(benchmark).toBeGreaterThan(-1);
      expect(gate).toBeGreaterThan(benchmark);
      expect(freeze).toBeGreaterThan(gate);
      expect(steps[gate].run).toContain(`browser-runtime-${target}.json`);
      expect(steps[gate]['continue-on-error'] ?? steps[gate].continueOnError).not.toBe(true);
      expect(steps[benchmark].env.OYVYO_BENCH_REPETITIONS).toBe('3');
    }
    expect(workflow.jobs['linux-x64'].steps.some((step: any) => step.run === 'xvfb-run -a npm run benchmark:browser')).toBe(true);
  });

  it('writes a closed diagnostic and fails when a candidate has no clean baseline', () => {
    const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-runtime-budget-'));
    try {
      const candidate = path.join(temp, 'candidate.json'), baselineFile = path.join(temp, 'baseline.json'), output = path.join(temp, 'gate.json');
      const dirtyBaseline = report(); dirtyBaseline.sourceDirty = true;
      fs.writeFileSync(baselineFile, JSON.stringify(dirtyBaseline));
      fs.writeFileSync(candidate, JSON.stringify(report()));
      const result = spawnSync(process.execPath, ['src/scripts/browser_runtime_regression_gate.cjs', 'compare',
        baselineFile, candidate, output], { encoding: 'utf8' });
      expect(result.status).toBe(1);
      expect(result.stderr.trim()).toBe('source_not_clean');
      expect(JSON.parse(fs.readFileSync(output, 'utf8'))).toMatchObject({ status: 'blocked', issue: 'source_not_clean', releaseAcceptance: false });
    } finally { fs.rmSync(temp, { recursive: true, force: true }); }
  });
});
