const test = require('node:test');
const assert = require('node:assert/strict');
const { summarizeReports } = require('./summarize_packaged_runtime_metrics.cjs');

const candidate = { executableSha256: '1'.repeat(64), appAsarSha256: '2'.repeat(64), sidecarSha256: '3'.repeat(64) };
const host = { osRelease: 'test-os', cpuModel: 'Synthetic CPU', logicalCores: 8, totalMemoryMb: 16384 };
function entry(file, uiMs, answerMs, outcome = 'completed', status = 'passed') {
  const report = {
    schemaVersion: 1, platform: 'darwin', arch: 'arm64', pathRestricted: true, externalProviderTested: false,
    candidate, host, cacheMethod: 'new process; OS cache uncontrolled', status, browserUiMs: uiMs, browserNavigationMs: uiMs + 50,
    syntheticChat: { scenario: 'conversation', outcome, answerPresent: outcome === 'completed', firstAnswerTextMs: answerMs,
      terminalMs: answerMs + 20, providerCalls: [{ phase: 'intent' }, { phase: 'answer' }] },
    startupResourceMetrics: { observedPeakRssMb: 500 + uiMs, cpuPercent: 20 + uiMs / 10 },
    idleResourceMetrics: { rssMb: { p50: 400 + uiMs, p95: 420 + uiMs }, cpuPercent: { p50: 2, p95: 4 } },
    syntheticChatResources: { observedPeakRssMb: 600 + uiMs, cpuPercent: 10 + uiMs / 10 },
  };
  return { file, bytes: Buffer.from(JSON.stringify(report)) };
}
function browserReport(overrides = {}) {
  const distribution = { samples: 9, p50: 10, p95: 12, mean: 10, stddev: 1, min: 9, max: 12 };
  const launchDistribution = { samples: 8, p50: 11, p95: 14, mean: 11.5, stddev: 1, min: 9, max: 14 };
  return {
    platform: 'darwin', architecture: 'arm64', candidate, host, repetitions: 3,
    startupByProcessLaunchPhase: { firstProcessLaunch: { samples: 1, startupMs: 20, targetTabs: 5 },
      subsequentFreshProcesses: launchDistribution, classification: 'first versus later process in job',
      limitations: 'OS cache uncontrolled' },
    scenarios: [5, 15, 30].map(tabs => ({ tabs, startupMs: distribution, tabOpenMs: distribution,
      tabSwitchMs: distribution, tabCloseMs: distribution, rssMb: distribution, cpuPercent: distribution,
      underRendererCpuLoad: { workloadTicks: distribution, rssMb: distribution, cpuPercent: distribution,
        processCount: distribution, rssMbByProcessType: {}, cpuPercentByProcessType: {} },
      afterClosingTabs: { rssMb: distribution, cpuPercent: distribution } })),
    methodology: { agent: 'panel closed; no inference' }, sourceRevision: 'abc', sourceDirty: true,
    ...overrides,
  };
}

test('summarizes only correct completed deliveries and retains suspended attempts', () => {
  const summary = summarizeReports([entry('/tmp/run-1.json', 100, 20), entry('/tmp/run-2.json', 110, 30),
    entry('/tmp/run-3.json', 120, null, 'suspended')]);
  assert.equal(summary.attempts, 3);
  assert.deepEqual(summary.outcomeCounts, { completed: 2, suspended: 1 });
  assert.equal(summary.correctVisibleDeliveries, 2);
  assert.deepEqual(summary.firstCorrectAnswerTextMs, { samples: 2, p50: 20, p95: 30, min: 20, max: 30, standardDeviation: 5 });
  assert.equal(summary.browserUiReadyMs.samples, 3);
  assert.equal(summary.realProviderTested, false);
  assert.deepEqual(summary.browserLoadBenchmark, { status: 'not-produced' });
  assert.equal(JSON.stringify(summary).includes('Synthetic CPU'), true);
  assert.equal(summary.records[0].file, 'run-1.json');
});

test('joins browser load measurements only for the same package and host', () => {
  const summary = summarizeReports([entry('/tmp/run-1.json', 100, 20), entry('/tmp/run-2.json', 110, 30),
    entry('/tmp/run-3.json', 120, 40)], browserReport());
  assert.equal(summary.browserLoadBenchmark.status, 'observed');
  assert.equal(summary.browserLoadBenchmark.agentInference, false);
  assert.deepEqual(summary.browserLoadBenchmark.scenarios.map(scenario => scenario.tabs), [5, 15, 30]);
  assert.equal(summary.browserLoadBenchmark.startupByProcessLaunchPhase.firstProcessLaunch.startupMs, 20);
  assert.deepEqual(summary.browserLoadBenchmark.scenarios[0].underRendererCpuLoad.cpuPercent,
    { samples: 9, p50: 10, p95: 12, mean: 10, stddev: 1, min: 9, max: 12 });
  assert.equal(summary.browserLoadBenchmark.launchPhaseLimitations, 'OS cache uncontrolled');
  const mismatched = browserReport({ candidate: { ...candidate, appAsarSha256: '4'.repeat(64) } });
  assert.throws(() => summarizeReports([entry('/tmp/run-1.json', 100, 20), entry('/tmp/run-2.json', 110, 30),
    entry('/tmp/run-3.json', 120, 40)], mismatched), /different package candidates/);
});

test('rejects browser benchmarks that omit load samples or startup launch phases', () => {
  const missingLoad = browserReport();
  delete missingLoad.scenarios[1].underRendererCpuLoad;
  assert.throws(() => summarizeReports([entry('/tmp/run-1.json', 100, 20), entry('/tmp/run-2.json', 110, 30),
    entry('/tmp/run-3.json', 120, 40)], missingLoad), /renderer-load scenario is missing workloadTicks/);
  const missingLaunch = browserReport();
  delete missingLaunch.startupByProcessLaunchPhase;
  assert.throws(() => summarizeReports([entry('/tmp/run-1.json', 100, 20), entry('/tmp/run-2.json', 110, 30),
    entry('/tmp/run-3.json', 120, 40)], missingLaunch), /first-process startup timing/);
});

test('refuses to pool different package candidates or hardware cohorts', () => {
  const incompatiblePackage = entry('/tmp/run-2.json', 110, 30);
  incompatiblePackage.bytes = Buffer.from(JSON.stringify({ ...JSON.parse(incompatiblePackage.bytes), candidate: { ...candidate, sidecarSha256: '4'.repeat(64) } }));
  assert.throws(() => summarizeReports([entry('/tmp/run-1.json', 100, 20), incompatiblePackage, entry('/tmp/run-3.json', 120, 40)]), /different package candidates/);
  const incompatibleHost = entry('/tmp/run-2.json', 110, 30);
  incompatibleHost.bytes = Buffer.from(JSON.stringify({ ...JSON.parse(incompatibleHost.bytes), host: { ...host, logicalCores: 12 } }));
  assert.throws(() => summarizeReports([entry('/tmp/run-1.json', 100, 20), incompatibleHost, entry('/tmp/run-3.json', 120, 40)]), /different hardware/);
});

test('requires three distinct reports and rejects a real provider cohort', () => {
  assert.throws(() => summarizeReports([entry('/tmp/run-1.json', 100, 20), entry('/tmp/run-2.json', 110, 30)]), /three packaged runs/);
  const real = entry('/tmp/run-1.json', 100, 20);
  real.bytes = Buffer.from(JSON.stringify({ ...JSON.parse(real.bytes), externalProviderTested: true }));
  assert.throws(() => summarizeReports([real, entry('/tmp/run-2.json', 110, 30), entry('/tmp/run-3.json', 120, 40)]), /real-provider report/);
});

test('keeps task outcome separate from a failed evidence collector', () => {
  const failedCollector = entry('/tmp/run-2.json', 110, 30, 'completed', 'failed');
  const summary = summarizeReports([entry('/tmp/run-1.json', 100, 20), failedCollector,
    entry('/tmp/run-3.json', 120, 40)]);
  assert.deepEqual(summary.outcomeCounts, { completed: 3 });
  assert.deepEqual(summary.collectorStatusCounts, { passed: 2, failed: 1 });
  assert.equal(summary.correctVisibleDeliveries, 2);
  assert.equal(summary.records[1].terminalOutcome, 'completed');
  assert.equal(summary.records[1].collectorStatus, 'failed');
  assert.equal(summary.records[1].correctVisibleDelivery, false);
});

test('rejects a cohort that never observed the packaged UI', () => {
  const makeFailed = index => {
    const failed = entry(`/tmp/failed-${index}.json`, null, null, 'not_observed', 'failed');
    failed.bytes = Buffer.from(JSON.stringify({ ...JSON.parse(failed.bytes), browserUiMs: null }));
    return failed;
  };
  assert.throws(() => summarizeReports([makeFailed(1), makeFailed(2), makeFailed(3)]), /No packaged UI readiness/);
});
