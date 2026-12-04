/* Aggregate comparable packaged synthetic runs without turning failures into latency samples. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

function distribution(values) {
  if (!values.length) return null;
  assert.ok(values.every(value => Number.isFinite(value) && value >= 0), 'Metric values must be finite and non-negative');
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  const rank = percentile => sorted[Math.ceil(sorted.length * percentile) - 1];
  return { samples: sorted.length, p50: rank(0.5), p95: rank(0.95), min: sorted[0], max: sorted.at(-1),
    standardDeviation: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length) };
}

function summarizeBrowserBenchmark(browserReport, firstReport) {
  if (!browserReport) return { status: 'not-produced' };
  assert.ok(browserReport.candidate && /^[a-f0-9]{64}$/i.test(browserReport.candidate.appAsarSha256) &&
    /^[a-f0-9]{64}$/i.test(browserReport.candidate.sidecarSha256), 'Browser benchmark candidate hashes are missing');
  assert.ok(browserReport.host && Number.isFinite(browserReport.host.logicalCores) &&
    Number.isFinite(browserReport.host.totalMemoryMb), 'Browser benchmark hardware metadata is missing');
  assert.equal(browserReport.platform, firstReport.platform, 'Cannot combine different platforms');
  assert.equal(browserReport.architecture, firstReport.arch, 'Cannot combine different architectures');
  assert.deepEqual(browserReport.candidate, firstReport.candidate, 'Cannot combine different package candidates');
  assert.deepEqual(browserReport.host, firstReport.host, 'Cannot combine different hardware cohorts');
  assert.ok(Number.isSafeInteger(browserReport.repetitions) && browserReport.repetitions >= 3,
    'Browser benchmark requires at least three repetitions');
  const launchPhases = browserReport.startupByProcessLaunchPhase;
  assert.ok(Number.isFinite(launchPhases?.firstProcessLaunch?.startupMs),
    'Browser benchmark is missing first-process startup timing');
  assert.ok(Number.isFinite(launchPhases?.subsequentFreshProcesses?.p50) &&
    Number.isFinite(launchPhases?.subsequentFreshProcesses?.p95),
  'Browser benchmark is missing repeated-process startup distribution');
  const scenarios = new Map((browserReport.scenarios || []).map(scenario => [scenario.tabs, scenario]));
  for (const tabs of [5, 15, 30]) {
    const scenario = scenarios.get(tabs);
    assert.ok(scenario, `Browser benchmark is missing the ${tabs}-tab scenario`);
    for (const metric of ['startupMs', 'tabOpenMs', 'tabSwitchMs', 'tabCloseMs', 'rssMb', 'cpuPercent']) {
      assert.ok(Number.isFinite(scenario[metric]?.samples) && scenario[metric].samples > 0,
        `Browser benchmark ${tabs}-tab scenario is missing ${metric}`);
    }
    for (const metric of ['workloadTicks', 'rssMb', 'cpuPercent', 'processCount']) {
      assert.ok(Number.isFinite(scenario.underRendererCpuLoad?.[metric]?.samples) && scenario.underRendererCpuLoad[metric].samples > 0,
        `Browser benchmark ${tabs}-tab renderer-load scenario is missing ${metric}`);
    }
  }
  return {
    status: 'observed',
    repetitionsPerTabScenario: browserReport.repetitions,
    agentInference: false,
    startupByProcessLaunchPhase: launchPhases,
    scenarios: [5, 15, 30].map(tabs => {
      const scenario = scenarios.get(tabs);
      return {
        tabs,
        startupMs: scenario.startupMs,
        tabOpenMs: scenario.tabOpenMs,
        tabSwitchMs: scenario.tabSwitchMs,
        tabCloseMs: scenario.tabCloseMs,
        rssMb: scenario.rssMb,
        cpuPercent: scenario.cpuPercent,
        underRendererCpuLoad: scenario.underRendererCpuLoad,
        afterClosingTabs: scenario.afterClosingTabs,
      };
    }),
    methodology: browserReport.methodology,
    launchPhaseMethodology: launchPhases.classification,
    launchPhaseLimitations: launchPhases.limitations,
    sourceRevision: browserReport.sourceRevision,
    sourceDirty: browserReport.sourceDirty,
  };
}

function summarizeReports(entries, browserReport = null) {
  assert.ok(Array.isArray(entries) && entries.length >= 3, 'At least three packaged runs are required');
  assert.equal(new Set(entries.map(entry => path.resolve(entry.file))).size, entries.length, 'Duplicate report path');
  const records = entries.map(({ file, bytes }) => {
    const report = JSON.parse(bytes.toString('utf8'));
    assert.equal(report.pathRestricted, true, file);
    assert.ok(['darwin', 'win32', 'linux'].includes(report.platform), file);
    assert.ok(typeof report.arch === 'string' && report.arch.length > 0, file);
    assert.notEqual(report.externalProviderTested, true, `Cannot pool a real-provider report: ${file}`);
    assert.ok(report.candidate && /^[a-f0-9]{64}$/i.test(report.candidate.appAsarSha256) &&
      /^[a-f0-9]{64}$/i.test(report.candidate.sidecarSha256), file);
    assert.ok(report.host && typeof report.host.cpuModel === 'string' && Number.isFinite(report.host.logicalCores) &&
      Number.isFinite(report.host.totalMemoryMb), file);
    const chat = report.syntheticChat;
    if (chat) assert.equal(chat.scenario, 'conversation', file);
    const terminalOutcome = typeof chat?.outcome === 'string' ? chat.outcome : 'not_observed';
    const correctVisibleDelivery = report.status === 'passed' && terminalOutcome === 'completed' && chat?.answerPresent === true &&
      Number.isFinite(chat.firstAnswerTextMs) && Number.isFinite(chat.terminalMs);
    return { report, file: path.basename(file), sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      collectorStatus: report.status, terminalOutcome, correctVisibleDelivery,
      ...(Number.isFinite(report.browserUiMs) ? { browserUiMs: report.browserUiMs } : {}),
      ...(Number.isFinite(report.browserNavigationMs) ? { browserNavigationMs: report.browserNavigationMs } : {}),
      ...(correctVisibleDelivery ? { firstAnswerTextMs: chat.firstAnswerTextMs, terminalMs: chat.terminalMs } : {}),
      ...(Number.isFinite(report.startupResourceMetrics?.observedPeakRssMb) ? { startupPeakRssMb: report.startupResourceMetrics.observedPeakRssMb } : {}),
      ...(Number.isFinite(report.startupResourceMetrics?.cpuPercent) ? { startupCpuPercent: report.startupResourceMetrics.cpuPercent } : {}),
      ...(Number.isFinite(report.idleResourceMetrics?.rssMb?.p50) ? { idleRssP50Mb: report.idleResourceMetrics.rssMb.p50 } : {}),
      ...(Number.isFinite(report.idleResourceMetrics?.rssMb?.p95) ? { idleRssP95Mb: report.idleResourceMetrics.rssMb.p95 } : {}),
      ...(Number.isFinite(report.idleResourceMetrics?.cpuPercent?.p50) ? { idleCpuP50Percent: report.idleResourceMetrics.cpuPercent.p50 } : {}),
      ...(Number.isFinite(report.idleResourceMetrics?.cpuPercent?.p95) ? { idleCpuP95Percent: report.idleResourceMetrics.cpuPercent.p95 } : {}),
      ...(Number.isFinite(report.syntheticChatResources?.observedPeakRssMb) ? { chatPeakRssMb: report.syntheticChatResources.observedPeakRssMb } : {}),
      ...(Number.isFinite(report.syntheticChatResources?.cpuPercent) ? { chatCpuPercent: report.syntheticChatResources.cpuPercent } : {}),
      syntheticProviderCalls: Array.isArray(chat?.providerCalls) ? chat.providerCalls.length : null,
    };
  });
  const first = records[0].report;
  for (const record of records.slice(1)) {
    assert.equal(record.report.platform, first.platform, 'Cannot pool different platforms');
    assert.equal(record.report.arch, first.arch, 'Cannot pool different architectures');
    assert.deepEqual(record.report.candidate, first.candidate, 'Cannot pool different package candidates');
    assert.deepEqual(record.report.host, first.host, 'Cannot pool different hardware or OS cohorts');
  }
  assert.ok(records.some(record => Number.isFinite(record.browserUiMs)), 'No packaged UI readiness was observed');
  const completed = records.filter(record => record.correctVisibleDelivery);
  const outcomeCounts = {};
  const collectorStatusCounts = {};
  for (const record of records) {
    outcomeCounts[record.terminalOutcome] = (outcomeCounts[record.terminalOutcome] || 0) + 1;
    collectorStatusCounts[record.collectorStatus] = (collectorStatusCounts[record.collectorStatus] || 0) + 1;
  }
  const metric = key => distribution(records.map(record => record[key]).filter(Number.isFinite));
  return {
    schemaVersion: 1,
    platform: first.platform,
    arch: first.arch,
    host: first.host,
    candidate: first.candidate,
    browserLoadBenchmark: summarizeBrowserBenchmark(browserReport, first),
    provider: 'local synthetic Ollama-compatible fixture',
    realProviderTested: false,
    scenario: 'synthetic conversation; fresh app process/profile per attempt',
    cacheMethod: first.cacheMethod || 'unrecorded',
    attempts: records.length,
    outcomeCounts,
    collectorStatusCounts,
    correctVisibleDeliveries: completed.length,
    browserUiReadyMs: metric('browserUiMs'),
    browserNavigationMs: metric('browserNavigationMs'),
    firstCorrectAnswerTextMs: distribution(completed.map(record => record.firstAnswerTextMs)),
    terminalDeliveryMs: distribution(completed.map(record => record.terminalMs)),
    startupPeakRssMb: metric('startupPeakRssMb'),
    startupCpuPercent: metric('startupCpuPercent'),
    idleRssPerRunP50Mb: metric('idleRssP50Mb'),
    idleRssPerRunP95Mb: metric('idleRssP95Mb'),
    idleCpuPerRunP50Percent: metric('idleCpuP50Percent'),
    idleCpuPerRunP95Percent: metric('idleCpuP95Percent'),
    syntheticChatPeakRssMb: metric('chatPeakRssMb'),
    syntheticChatCpuPercent: metric('chatCpuPercent'),
    syntheticProviderCalls: distribution(records.map(record => record.syntheticProviderCalls).filter(Number.isFinite)),
    records: records.map(({ report, ...record }) => record),
    limits: ['Three attempts provide a smoke distribution, not a reliable tail estimate; p95 is the maximum observed.',
      'Synthetic fixture timings are not real provider latency. Fresh processes/profiles do not control OS file caches.',
      'RSS sums shared pages and CPU sampling may omit short-lived processes. Per-run idle p50/p95 are summarized as run-level distributions.'],
  };
}

function summarizeFiles(files, browserPath) {
  const browserReport = browserPath && fs.existsSync(browserPath)
    ? JSON.parse(fs.readFileSync(browserPath, 'utf8'))
    : null;
  return summarizeReports(files.map(file => ({ file, bytes: fs.readFileSync(file) })), browserReport);
}

if (require.main === module) {
  const [output, ...args] = process.argv.slice(2);
  let browserPath;
  const browserIndex = args.indexOf('--browser');
  if (browserIndex >= 0) browserPath = args.splice(browserIndex, 2)[1];
  assert.ok(output && args.length >= 3 && (browserIndex < 0 || browserPath),
    'Usage: node summarize_packaged_runtime_metrics.cjs output.json [--browser browser-runtime.json] run-1.json run-2.json run-3.json [more-runs.json ...]');
  fs.writeFileSync(path.resolve(output), `${JSON.stringify(summarizeFiles(args, browserPath), null, 2)}\n`, { flag: 'wx' });
}
module.exports = { distribution, summarizeReports, summarizeBrowserBenchmark };
