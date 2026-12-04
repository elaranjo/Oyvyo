/* Build candidate-bound performance evidence from reviewed native measurements.
 * This normalizes measurements; it does not run benchmarks or attest their source. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const gate = require('./agent_candidate_gate.cjs');
const browserRuntimeGate = require('./browser_runtime_regression_gate.cjs');

const METRIC_NAMES = [...new Set(Object.values(gate.PERFORMANCE_METRICS).flat())];
const ASSERTIONS = Object.freeze({
  'cold-warm': ['coldLaunchesCompleted', 'warmLaunchesCompleted'],
  'p50-p95': ['firstFeedbackObserved', 'correctDeliveryObserved'],
  'provider-calls': ['providerCallsCorrelatedToTask'],
  'cpu-memory': ['browserAndSidecarIncluded', 'allSamplesCaptured'],
  'queues-cancel': ['queuedCancellationNotDispatched', 'followingRequestCompleted', 'queueBounded'],
  'prolonged-release': ['soakCompleted', 'capabilityReleased', 'postReleaseGrowthWithinBudget'],
});
const hash = value => crypto.createHash('sha256').update(value).digest('hex');
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, fields) => isObject(value) && Object.keys(value).sort().join('|') === [...fields].sort().join('|');
function requireThat(condition, code) { if (!condition) throw new Error(code); }

function nativeTarget(platform = process.platform, arch = process.arch) {
  const target = platform === 'darwin' && arch === 'arm64' ? 'darwin-arm64' :
    platform === 'win32' && arch === 'x64' ? 'win32-x64' :
      platform === 'linux' && arch === 'x64' ? 'linux-x64' : undefined;
  requireThat(target !== undefined, 'measurement_host_unsupported');
  return target;
}

function validateRuns(runs, metricNames, label) {
  requireThat(Array.isArray(runs) && runs.length >= 3, `${label}_three_runs_required`);
  const ids = new Set();
  const values = Object.fromEntries(metricNames.map(name => [name, []]));
  const requiresProviderSequences = metricNames.includes('providerCallsPerTask');
  for (const run of runs) {
    requireThat(exact(run, requiresProviderSequences ? ['runId', 'metrics', 'providerRequestSequences'] : ['runId', 'metrics']) && typeof run.runId === 'string' &&
      /^[a-zA-Z0-9_-]{1,100}$/.test(run.runId) && !ids.has(run.runId) && exact(run.metrics, metricNames), `${label}_run_invalid`);
    ids.add(run.runId);
    for (const name of metricNames) {
      requireThat(Number.isFinite(run.metrics[name]) && run.metrics[name] >= 0, `${label}_metric_invalid`);
      if (name === 'providerCallsPerTask') requireThat(Number.isSafeInteger(run.metrics[name]), `${label}_metric_invalid`);
      values[name].push(run.metrics[name]);
    }
    if (requiresProviderSequences) {
      const sequences = run.providerRequestSequences;
      requireThat(Array.isArray(sequences) && sequences.every(sequence => Number.isSafeInteger(sequence) && sequence > 0) &&
        new Set(sequences).size === sequences.length, `${label}_provider_sequences_invalid`);
      requireThat(sequences.length === run.metrics.providerCallsPerTask, `${label}_provider_sequence_count_mismatch`);
    }
  }
  return { runIds: [...ids], values };
}

function summarize(values) {
  requireThat(Array.isArray(values) && values.length >= 3 && values.every(value => Number.isFinite(value) && value >= 0), 'metric_samples_invalid');
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  return { samples: sorted.length,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    max: sorted.at(-1),
    stddev: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length) };
}

function exactAssertions(check, value) {
  const fields = ASSERTIONS[check];
  requireThat(fields && exact(value, fields) && Object.values(value).every(item => typeof item === 'boolean'), `${check}_assertions_missing`);
  return value;
}

function validateRuntimeRegression(receipt, target) {
  try { return gate.validateBrowserRuntimeRegression(receipt, target); }
  catch { requireThat(false, 'browser_runtime_regression_invalid'); }
}

function buildEvidence({ repository, manifest, identity, baselineInput, candidateInput, runtimeCandidate, runtimeCandidateBytes, runtimeRegression }) {
  requireThat(exact(identity, ['target', 'revision', 'sourceFingerprint']) &&
    exact(manifest, ['schemaVersion', 'target', 'revision', 'sourceFingerprint', 'files']) &&
    manifest.schemaVersion === 1 && manifest.target === identity.target && manifest.revision === identity.revision &&
    manifest.sourceFingerprint === identity.sourceFingerprint && gate.TARGETS.includes(identity.target), 'candidate_identity_invalid');
  requireThat(identity.target === nativeTarget(), 'measurement_host_target_mismatch');
  requireThat(gate.sourceFingerprint(repository) === identity.sourceFingerprint, 'candidate_source_fingerprint_mismatch');
  requireThat(exact(baselineInput, ['target', 'nativeTarget', 'synthetic', 'sourceRevision', 'hardwareFingerprint', 'methodologyFingerprint', 'runs', 'soakPolicy', 'soakRuns']) &&
    baselineInput.target === identity.target && baselineInput.nativeTarget === identity.target && baselineInput.synthetic === false &&
    /^[a-f0-9]{40,64}$/.test(baselineInput.sourceRevision || '') &&
    /^[a-f0-9]{64}$/.test(baselineInput.hardwareFingerprint || '') && /^[a-f0-9]{64}$/.test(baselineInput.methodologyFingerprint || '') &&
    JSON.stringify(baselineInput.soakPolicy) === JSON.stringify(gate.PROLONGED_RELEASE_POLICY), 'baseline_input_invalid');
  const baselineSourceFingerprint = gate.sourceFingerprintAtRevision(repository, baselineInput.sourceRevision);
  const baselineRuns = validateRuns(baselineInput.runs, METRIC_NAMES, 'baseline');
  const baselineRunIds = new Set(baselineRuns.runIds);
  const baselineSoakRuns = gate.validateProlongedReleaseEvidence(baselineInput.soakRuns, baselineRuns.runIds);
  baselineSoakRuns.forEach((soak, index) => requireThat(
    baselineInput.runs[index].metrics.postReleaseGrowthMiB === gate.postReleaseGrowthMiB(soak.cycles), 'baseline_retention_metric_mismatch'));
  const baselineMetrics = Object.fromEntries(METRIC_NAMES.map(name => [name, summarize(baselineRuns.values[name])]));
  const baseline = { schemaVersion: 1, gate: 'performance-baseline', target: identity.target,
    sourceRevision: baselineInput.sourceRevision, sourceFingerprint: baselineSourceFingerprint, sourceClean: true,
    hardwareFingerprint: baselineInput.hardwareFingerprint, methodologyFingerprint: baselineInput.methodologyFingerprint,
    runIds: baselineRuns.runIds, margin: gate.PERFORMANCE_MARGIN, metrics: baselineMetrics,
    soakPolicy: gate.PROLONGED_RELEASE_POLICY, soakRuns: baselineInput.soakRuns };
  const baselineBytes = Buffer.from(`${JSON.stringify(baseline, null, 2)}\n`);
  const baselineSha256 = hash(baselineBytes);
  const candidateId = gate.encodedHash(manifest);
  requireThat(exact(candidateInput, ['target', 'nativeTarget', 'synthetic', 'hardwareFingerprint', 'methodologyFingerprint', 'checks']) &&
    candidateInput.target === identity.target && candidateInput.nativeTarget === identity.target && candidateInput.synthetic === false &&
    candidateInput.hardwareFingerprint === baselineInput.hardwareFingerprint &&
    candidateInput.methodologyFingerprint === baselineInput.methodologyFingerprint &&
    exact(candidateInput.checks, Object.keys(gate.PERFORMANCE_METRICS)), 'candidate_measurements_invalid');
  requireThat(Buffer.isBuffer(runtimeCandidateBytes) && isObject(runtimeCandidate) && runtimeCandidate.schemaVersion === 2 &&
    runtimeCandidate.sourceRevision === identity.revision && runtimeCandidate.sourceDirty === false &&
    `${runtimeCandidate.platform}-${runtimeCandidate.architecture}` === identity.target, 'browser_runtime_candidate_invalid');
  try { browserRuntimeGate.safeReport(runtimeCandidate); }
  catch { requireThat(false, 'browser_runtime_candidate_invalid'); }
  requireThat(hash(runtimeCandidateBytes) === runtimeRegression.candidateSha256 &&
    JSON.stringify(runtimeCandidate.candidate) === JSON.stringify(runtimeRegression.candidateArtifact), 'browser_runtime_candidate_mismatch');
  validateRuntimeRegression(runtimeRegression, identity.target);

  const receipts = {};
  const baselineReceiptMetrics = Object.fromEntries(METRIC_NAMES.map(name => [name, {
    ...baselineMetrics[name], limits: gate.derivedPerformanceLimits(baselineMetrics[name]),
  }]));
  receipts['performance-versioned-baseline.json'] = makeReceipt('versioned-baseline', baselineRuns.runIds,
    baselineReceiptMetrics, { baselineFrozen: true }, true, baselineInput.soakRuns);
  for (const [check, names] of Object.entries(gate.PERFORMANCE_METRICS)) {
    const row = candidateInput.checks[check];
    requireThat(exact(row, check === 'prolonged-release' ? ['runs', 'assertions', 'soakRuns'] : ['runs', 'assertions']), `${check}_input_invalid`);
    const runs = validateRuns(row.runs, names, check);
    requireThat(!runs.runIds.some(runId => baselineRunIds.has(runId)), `${check.replace(/-/g, '_')}_run_ids_overlap_baseline`);
    const assertions = exactAssertions(check, row.assertions);
    const soakRuns = check === 'prolonged-release'
      ? gate.validateProlongedReleaseEvidence(row.soakRuns, runs.runIds) : undefined;
    if (check === 'prolonged-release') soakRuns.forEach((soak, index) => requireThat(
      row.runs[index].metrics.postReleaseGrowthMiB === gate.postReleaseGrowthMiB(soak.cycles), 'prolonged_release_metric_mismatch'));
    const metrics = Object.fromEntries(names.map(name => [name, {
      ...summarize(runs.values[name]), limits: gate.derivedPerformanceLimits(baselineMetrics[name]),
    }]));
    const withinBudget = names.every(name => {
      const measured = metrics[name], limits = measured.limits;
      return measured.p50 <= limits.p50 && measured.p95 <= limits.p95 && measured.max <= limits.max;
    }) && Object.values(assertions).every(Boolean);
    receipts[`performance-${check}.json`] = makeReceipt(check, runs.runIds, metrics, assertions, withinBudget, soakRuns);
  }
  function makeReceipt(check, runIds, metrics, assertions, passed, soakRuns) {
    return { schemaVersion: 1, gate: 'performance-check', check, candidateId, revision: identity.revision,
      sourceFingerprint: identity.sourceFingerprint, target: identity.target, nativeTarget: identity.target,
      status: passed ? 'passed' : 'failed', synthetic: false, baselineSha256,
      hardwareFingerprint: baselineInput.hardwareFingerprint, methodologyFingerprint: baselineInput.methodologyFingerprint,
      runIds, metrics, assertions,
      ...(check === 'versioned-baseline' || check === 'prolonged-release' ? {
        soakPolicy: gate.PROLONGED_RELEASE_POLICY,
        soakRuns: check === 'versioned-baseline' ? baselineInput.soakRuns : soakRuns,
      } : {}) };
  }
  const runtimeRegressionBytes = Buffer.from(`${JSON.stringify(runtimeRegression, null, 2)}\n`);
  const performanceReport = {
    schemaVersion: 1, gate: 'performance', candidateId, revision: identity.revision,
    sourceFingerprint: identity.sourceFingerprint, target: identity.target, nativeTarget: identity.target,
    status: Object.values(receipts).every(receipt => receipt.status === 'passed') && runtimeRegression.status === 'within-budget' ? 'passed' : 'failed',
    synthetic: false, checks: {},
  };
  const ref = (file, bytes) => ({ path: file, sha256: hash(bytes) });
  performanceReport.checks['versioned-baseline'] = { passed: true, evidence: [
    ref('performance-baseline-source.json', baselineBytes),
    ref('performance-versioned-baseline.json', Buffer.from(`${JSON.stringify(receipts['performance-versioned-baseline.json'], null, 2)}\n`)),
    ref('measurement-input-baseline.json', Buffer.from(`${JSON.stringify(baselineInput, null, 2)}\n`)),
  ] };
  for (const check of Object.keys(gate.PERFORMANCE_METRICS)) {
    const name = `performance-${check}.json`;
    const bytes = Buffer.from(`${JSON.stringify(receipts[name], null, 2)}\n`);
    performanceReport.checks[check] = { passed: receipts[name].status === 'passed', evidence: [ref(name, bytes),
      ref('measurement-input-candidate.json', Buffer.from(`${JSON.stringify(candidateInput, null, 2)}\n`))] };
  }
  performanceReport.checks['browser-runtime-regression'] = { passed: runtimeRegression.status === 'within-budget', evidence: [
    ref('browser-runtime-candidate.json', runtimeCandidateBytes),
    ref('performance-browser-runtime-regression.json', runtimeRegressionBytes),
  ] };
  return { baseline, baselineBytes, baselineSha256, receipts, runtimeRegression, runtimeRegressionBytes, performanceReport,
    runtimeCandidateBytes,
    baselineInputBytes: Buffer.from(`${JSON.stringify(baselineInput, null, 2)}\n`),
    candidateInputBytes: Buffer.from(`${JSON.stringify(candidateInput, null, 2)}\n`) };
}

function writeEvidence(output, evidence) {
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.mkdirSync(output, { recursive: false });
  fs.writeFileSync(path.join(output, 'performance-baseline-source.json'), evidence.baselineBytes, { flag: 'wx', mode: 0o600 });
  for (const [name, receipt] of Object.entries(evidence.receipts)) {
    fs.writeFileSync(path.join(output, name), `${JSON.stringify(receipt, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
  }
  fs.writeFileSync(path.join(output, 'performance-browser-runtime-regression.json'), evidence.runtimeRegressionBytes, { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(path.join(output, 'browser-runtime-candidate.json'), evidence.runtimeCandidateBytes, { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(path.join(output, 'measurement-input-baseline.json'), evidence.baselineInputBytes, { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(path.join(output, 'measurement-input-candidate.json'), evidence.candidateInputBytes, { flag: 'wx', mode: 0o600 });
  fs.writeFileSync(path.join(output, 'performance.json'), `${JSON.stringify(evidence.performanceReport, null, 2)}\n`, { flag: 'wx', mode: 0o600 });
}

if (require.main === module) {
  try {
    const [repository, manifestFile, identityFile, baselineFile, candidateFile, runtimeCandidateFile, runtimeRegressionFile, output] = process.argv.slice(2);
    requireThat(repository && manifestFile && identityFile && baselineFile && candidateFile && runtimeCandidateFile && runtimeRegressionFile && output,
      'usage_invalid: node agent_performance_evidence.cjs <repo> <manifest.json> <identity.json> <baseline-runs.json> <candidate-runs.json> <browser-runtime-candidate.json> <browser-runtime-regression.json> <new-output-dir>');
    const read = file => JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
    const runtimeCandidateBytes = fs.readFileSync(path.resolve(runtimeCandidateFile));
    const evidence = buildEvidence({ repository: path.resolve(repository), manifest: read(manifestFile), identity: read(identityFile),
      baselineInput: read(baselineFile), candidateInput: read(candidateFile), runtimeCandidate: JSON.parse(runtimeCandidateBytes.toString('utf8')),
      runtimeCandidateBytes, runtimeRegression: read(runtimeRegressionFile) });
    writeEvidence(path.resolve(output), evidence);
    const failed = Object.values(evidence.receipts).filter(receipt => receipt.status !== 'passed').map(receipt => receipt.check);
    if (evidence.runtimeRegression.status !== 'within-budget') failed.push('browser-runtime-regression');
    console.log(JSON.stringify({ status: evidence.performanceReport.status === 'passed' ? 'prepared' : 'blocked', candidateId: evidence.receipts['performance-versioned-baseline.json'].candidateId,
      baselineSha256: evidence.baselineSha256, failedChecks: failed, report: evidence.performanceReport.status, output: path.resolve(output) }));
    if (evidence.performanceReport.status !== 'passed') process.exitCode = 1;
  } catch (error) {
    console.error(error instanceof Error && /^[a-z0-9_: ./<>.-]+$/.test(error.message) ? error.message : 'performance_evidence_invalid');
    process.exitCode = 1;
  }
}

module.exports = { METRIC_NAMES, ASSERTIONS, nativeTarget, summarize, validateRuns, validateRuntimeRegression, buildEvidence, writeEvidence };
