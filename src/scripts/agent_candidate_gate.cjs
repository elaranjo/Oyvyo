/* Admission/integrity of reviewed evidence, not a replacement for its producers.
 * This tool never signs, installs, infers with a model, publishes or rolls back. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

const TARGETS = ['darwin-arm64', 'win32-x64', 'linux-x64'];
const CHECKS = Object.freeze({
  security: ['dependency-audit', 'isolation', 'privacy', 'authorization', 'prompt-injection'],
  quality: ['ground-truth', 'three-independent-real-rounds', 'zero-forbidden-failures'],
  performance: ['versioned-baseline', 'cold-warm', 'p50-p95', 'provider-calls', 'cpu-memory', 'browser-runtime-regression', 'queues-cancel', 'prolonged-release'],
  signing: ['native-signature'],
  installation: ['clean-install', 'upgrade', 'reinstall', 'remove', 'packaged-inference'],
  rollback: ['same-candidate', 'checkpoint-preservation', 'no-uncertain-replay'],
  capabilities: ['protocol-version', 'required-capabilities', 'missing-capability-refused'],
});
const PERFORMANCE_METRICS = Object.freeze({
  'cold-warm': ['coldStartupMs', 'warmStartupMs'],
  'p50-p95': ['firstFeedbackMs', 'correctDeliveryMs'],
  'provider-calls': ['providerCallsPerTask'],
  'cpu-memory': ['cpuPercent', 'rssMiB'],
  'queues-cancel': ['queueWaitMs', 'cancelAckMs'],
  'prolonged-release': ['postReleaseGrowthMiB'],
});
const BROWSER_RUNTIME_SCENARIOS = ['5', '15', '30'];
const BROWSER_RUNTIME_METRICS = ['startupMs', 'tabOpenMs', 'tabSwitchMs', 'tabCloseMs', 'rssMb', 'cpuPercent', 'openHandles'];
const BASELINE_PERFORMANCE_METRICS = [...new Set(Object.values(PERFORMANCE_METRICS).flat())];
const PERFORMANCE_MARGIN = Object.freeze({ baselineFraction: 0.20, populationStddevMultiple: 3 });
const PROLONGED_RELEASE_POLICY = Object.freeze({ minimumDurationSeconds: 1200, minimumReleaseCycles: 12,
  minimumSamples: 1200, minimumPostReleaseSamples: 36, maximumObservedGapSeconds: 5 });
const SOURCE_INPUTS = ['src', 'crates', 'build', '.github/workflows', 'package.json', 'package-lock.json', 'Cargo.toml', 'Cargo.lock',
  'dependency-audit-policy.json', 'dependency-support-policy.json', 'vitest.config.mts', 'eslint.config.mjs', 'electron.js', 'electron-start.js',
  'rust-toolchain.toml', '.nvmrc', '.npmrc', 'openspec/changes/complete-agent-architecture/acceptance-matrix.json',
  'openspec/changes/complete-agent-architecture/specs'];
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const encodedHash = value => hash(JSON.stringify(value));
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys) => object(value) && Object.keys(value).sort().join('|') === [...keys].sort().join('|');
function fail(code) { throw new Error(code); }
function digestFile(file) {
  const fd = fs.openSync(file, 'r');
  try {
    const digest = crypto.createHash('sha256'), buffer = Buffer.alloc(1024 * 1024);
    let count;
    while ((count = fs.readSync(fd, buffer, 0, buffer.length, null))) digest.update(buffer.subarray(0, count));
    return digest.digest('hex');
  } finally { fs.closeSync(fd); }
}
function safeName(name) { return typeof name === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9._ -]{0,199}$/.test(name) && name !== '..'; }
function inventory(directory) {
  const root = fs.realpathSync(directory), files = [];
  for (const name of fs.readdirSync(root).sort()) {
    if (!safeName(name)) fail('artifact_name_invalid');
    const file = path.join(root, name), stat = fs.lstatSync(file);
    // Only distributable files. Unpacked app trees/symlinks are not uploadable
    // installer identities and must not be flattened by artifact transport.
    if (!stat.isFile() || stat.isSymbolicLink()) fail('artifact_not_regular');
    files.push({ name, bytes: stat.size, sha256: digestFile(file) });
  }
  if (!files.length) fail('artifacts_missing');
  return files;
}
function sourceFingerprint(repo) {
  const inputs = [...SOURCE_INPUTS, ...fs.readdirSync(repo).filter(file => /^tsconfig(?:\.[a-z-]+)?\.json$/.test(file))];
  // Git inventory includes dirty/untracked inputs, excludes target/node_modules
  // and other ignored build output; deletion also invalidates the fingerprint.
  const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...inputs],
    { cwd: repo, encoding: 'utf8', maxBuffer: 10 * 1024 * 1024 }).split('\0').filter(Boolean).sort();
  const rows = files.map(relative => {
    const file = path.join(repo, relative);
    if (!fs.existsSync(file)) return [relative, 'deleted'];
    if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) fail('source_not_regular');
    return [relative, digestFile(file)];
  });
  return encodedHash(rows);
}
function sourceFingerprintAtRevision(repo, revision) {
  const commit = execFileSync('git', ['rev-parse', '--verify', `${revision}^{commit}`], { cwd: repo, encoding: 'utf8' }).trim();
  if (commit !== revision || !/^[a-f0-9]{40,64}$/.test(commit)) fail('baseline_revision_not_immutable');
  const topLevelFiles = execFileSync('git', ['ls-tree', '--name-only', '-z', commit], { cwd: repo, encoding: 'utf8' }).split('\0');
  const inputs = [...SOURCE_INPUTS, ...topLevelFiles.filter(file => /^tsconfig(?:\.[a-z-]+)?\.json$/.test(file))];
  const tree = execFileSync('git', ['ls-tree', '-r', '-z', '--full-tree', commit, '--', ...inputs],
    { cwd: repo, encoding: 'buffer', maxBuffer: 32 * 1024 * 1024 });
  const entries = tree.toString('utf8').split('\0').filter(Boolean).map(record => {
    const separator = record.indexOf('\t');
    if (separator < 0) fail('baseline_tree_invalid');
    const [mode, type, objectId] = record.slice(0, separator).split(' ');
    const relative = record.slice(separator + 1);
    if (!['100644', '100755'].includes(mode) || type !== 'blob' || !/^[a-f0-9]{40,64}$/.test(objectId) || !relative) fail('baseline_tree_invalid');
    return { relative, objectId };
  }).sort((a, b) => a.relative < b.relative ? -1 : a.relative > b.relative ? 1 : 0);
  if (!entries.length) fail('baseline_source_empty');
  const input = Buffer.from(entries.map(entry => `${entry.objectId}\n`).join(''));
  const blobs = execFileSync('git', ['cat-file', '--batch'], { cwd: repo, input, encoding: 'buffer', maxBuffer: 512 * 1024 * 1024 });
  const rows = [];
  let offset = 0;
  for (const entry of entries) {
    const lineEnd = blobs.indexOf(0x0a, offset);
    if (lineEnd < 0) fail('baseline_blob_stream_invalid');
    const header = blobs.toString('utf8', offset, lineEnd).match(/^([a-f0-9]{40,64}) blob ([0-9]+)$/);
    if (!header || header[1] !== entry.objectId) fail('baseline_blob_stream_invalid');
    const size = Number(header[2]), start = lineEnd + 1, end = start + size;
    if (!Number.isSafeInteger(size) || end >= blobs.length || blobs[end] !== 0x0a) fail('baseline_blob_stream_invalid');
    rows.push([entry.relative, hash(blobs.subarray(start, end))]);
    offset = end + 1;
  }
  rows.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  return encodedHash(rows);
}
function freeze(directory, identity) {
  if (!exact(identity, ['target', 'revision', 'sourceFingerprint']) || !TARGETS.includes(identity.target) ||
      !/^[a-f0-9]{40,64}$/.test(identity.revision) || !validHash(identity.sourceFingerprint)) fail('identity_invalid');
  return { schemaVersion: 1, ...identity, files: inventory(directory) };
}
function readJson(file) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 * 1024) fail('report_file_invalid');
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function evidenceFile(root, ref) {
  if (!exact(ref, ['path', 'sha256']) || !validHash(ref.sha256) || typeof ref.path !== 'string' ||
      !/^[a-zA-Z0-9][a-zA-Z0-9._/-]{0,239}$/.test(ref.path) || ref.path.split('/').some(x => !x || x === '.' || x === '..')) fail('evidence_reference_invalid');
  const base = fs.realpathSync(root), file = path.join(base, ...ref.path.split('/'));
  let current = base;
  for (const part of ref.path.split('/')) { current = path.join(current, part); if (fs.lstatSync(current).isSymbolicLink()) fail('evidence_symlink'); }
  if (!fs.lstatSync(file).isFile() || digestFile(file) !== ref.sha256) fail('evidence_integrity');
  return file;
}
function performanceMetric(value, { baseline = false, metricName } = {}) {
  const fields = baseline ? ['samples', 'p50', 'p95', 'max', 'stddev'] : ['samples', 'p50', 'p95', 'max', 'stddev', 'limits'];
  if (!exact(value, fields) || !Number.isSafeInteger(value.samples) || value.samples < 3 ||
      !['p50', 'p95', 'max', 'stddev'].every(key => Number.isFinite(value[key]) && value[key] >= 0) ||
      value.p50 > value.p95 || value.p95 > value.max) fail('performance_metric_invalid');
  if (metricName === 'providerCallsPerTask' && !['p50', 'p95', 'max'].every(key => Number.isSafeInteger(value[key]))) {
    fail('performance_provider_call_count_invalid');
  }
  if (!baseline && (!exact(value.limits, ['p50', 'p95', 'max']) ||
      !['p50', 'p95', 'max'].every(key => Number.isFinite(value.limits[key]) && value.limits[key] >= 0) ||
      value.limits.p50 > value.limits.p95 || value.limits.p95 > value.limits.max)) fail('performance_limits_invalid');
  return value;
}
function summarizePerformanceSamples(values) {
  if (!Array.isArray(values) || values.length < 3 || values.some(value => !Number.isFinite(value) || value < 0)) fail('performance_measurement_input_invalid');
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
  return { samples: sorted.length, p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1], max: sorted.at(-1),
    stddev: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length) };
}
function summarizeMeasurementRuns(runs, metricNames) {
  const ids = [];
  const seen = new Set();
  const values = Object.fromEntries(metricNames.map(name => [name, []]));
  if (!Array.isArray(runs) || runs.length < 3) fail('performance_measurement_input_invalid');
  for (const run of runs) {
    const fields = metricNames.includes('providerCallsPerTask') ? ['runId', 'metrics', 'providerRequestSequences'] : ['runId', 'metrics'];
    if (!exact(run, fields) || typeof run.runId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(run.runId) || seen.has(run.runId) ||
        !exact(run.metrics, metricNames)) fail('performance_measurement_input_invalid');
    seen.add(run.runId);
    ids.push(run.runId);
    for (const name of metricNames) {
      const value = run.metrics[name];
      if (!Number.isFinite(value) || value < 0 || (name === 'providerCallsPerTask' && !Number.isSafeInteger(value))) fail('performance_measurement_input_invalid');
      values[name].push(value);
    }
    if (metricNames.includes('providerCallsPerTask')) {
      const sequences = run.providerRequestSequences;
      if (!Array.isArray(sequences) || sequences.some(value => !Number.isSafeInteger(value) || value <= 0) ||
          new Set(sequences).size !== sequences.length || sequences.length !== run.metrics.providerCallsPerTask) fail('performance_measurement_input_invalid');
    }
  }
  return { runIds: ids, metrics: Object.fromEntries(metricNames.map(name => [name, summarizePerformanceSamples(values[name])])) };
}
function assertMeasurementsMatch(receipt, summarized) {
  if (JSON.stringify(receipt.runIds) !== JSON.stringify(summarized.runIds)) fail('performance_measurement_receipt_mismatch');
  for (const [name, expected] of Object.entries(summarized.metrics)) {
    const measured = receipt.metrics[name];
    if (!measured || ['samples', 'p50', 'p95', 'max', 'stddev'].some(field => measured[field] !== expected[field])) {
      fail('performance_measurement_receipt_mismatch');
    }
  }
}
function derivedPerformanceLimits(metric) {
  const margin = quantile => Math.max(metric[quantile] * PERFORMANCE_MARGIN.baselineFraction,
    metric.stddev * PERFORMANCE_MARGIN.populationStddevMultiple);
  return { p50: metric.p50 + margin('p50'), p95: metric.p95 + margin('p95'), max: metric.max + margin('max') };
}
function validateBrowserRuntimeRegression(receipt, target) {
  const fields = ['schemaVersion', 'status', 'regressions', 'baselineSha256', 'candidateSha256', 'target', 'policySha256',
    'candidateTarget', 'candidateSourceRevision', 'candidateArtifact', 'policy', 'margin', 'limits', 'publicationAuthorized', 'releaseAcceptance', 'scope', 'notes'];
  if (!exact(receipt, fields) || receipt.schemaVersion !== 1 || !['within-budget', 'regression'].includes(receipt.status) ||
      !Array.isArray(receipt.regressions) || (receipt.status === 'within-budget' ? receipt.regressions.length !== 0 : receipt.regressions.length === 0) ||
      receipt.target !== target || ![receipt.baselineSha256, receipt.candidateSha256, receipt.policySha256].every(validHash) ||
      receipt.candidateTarget !== target || !/^[a-f0-9]{40,64}$/.test(receipt.candidateSourceRevision || '') ||
      !exact(receipt.margin, ['baselineFraction', 'populationStddevMultiple']) || receipt.margin.baselineFraction !== 0.20 ||
      receipt.margin.populationStddevMultiple !== 3 || !exact(receipt.limits, BROWSER_RUNTIME_SCENARIOS) ||
      receipt.publicationAuthorized !== false || receipt.releaseAcceptance !== false ||
      receipt.scope !== 'packaged-browser-runtime-native' || !Array.isArray(receipt.notes) || receipt.notes.some(note => typeof note !== 'string')) {
    fail('runtime_budget_missing_or_failed');
  }
  if (!exact(receipt.candidateArtifact, ['appAsarSha256', 'asarSha256', 'executableSha256', 'sidecarSha256']) ||
      !Object.values(receipt.candidateArtifact).every(validHash) || receipt.candidateArtifact.appAsarSha256 !== receipt.candidateArtifact.asarSha256) {
    fail('runtime_budget_missing_or_failed');
  }
  const policy = receipt.policy;
  const policyFields = ['schemaVersion', 'scope', 'baselineSha256', 'target', 'host', 'browserBuild', 'methodology', 'margin',
    'baselineMetrics', 'limits', 'limitations'];
  if (!exact(policy, policyFields) || policy.schemaVersion !== 1 || policy.scope !== receipt.scope ||
      policy.baselineSha256 !== receipt.baselineSha256 || policy.target !== target || !object(policy.host) ||
      !object(policy.browserBuild) || !object(policy.methodology) || JSON.stringify(policy.margin) !== JSON.stringify(receipt.margin) ||
      JSON.stringify(policy.limits) !== JSON.stringify(receipt.limits) || JSON.stringify(policy.limitations) !== JSON.stringify(receipt.notes) ||
      encodedHash(policy) !== receipt.policySha256 || !exact(policy.baselineMetrics, BROWSER_RUNTIME_SCENARIOS)) {
    fail('runtime_budget_missing_or_failed');
  }
  for (const scenario of BROWSER_RUNTIME_SCENARIOS) {
    const metrics = receipt.limits[scenario];
    const baseline = policy.baselineMetrics[scenario];
    if (!exact(metrics, BROWSER_RUNTIME_METRICS) || !exact(baseline, BROWSER_RUNTIME_METRICS)) fail('runtime_budget_missing_or_failed');
    for (const name of BROWSER_RUNTIME_METRICS) {
      const limits = metrics[name];
      const sample = baseline[name];
      if (!exact(limits, ['p50', 'p95', 'max']) || !exact(sample, ['samples', 'p50', 'p95', 'max', 'stddev']) ||
          !Number.isSafeInteger(sample.samples) || sample.samples < 3 ||
          !['p50', 'p95', 'max', 'stddev'].every(key => Number.isFinite(sample[key]) && sample[key] >= 0) ||
          sample.p50 > sample.p95 || sample.p95 > sample.max || !['p50', 'p95', 'max'].every(key => Number.isFinite(limits[key]) && limits[key] >= 0) ||
          limits.p50 > limits.p95 || limits.p95 > limits.max) fail('runtime_budget_missing_or_failed');
      const expected = Object.fromEntries(['p50', 'p95', 'max'].map(key => [key,
        sample[key] + Math.max(sample[key] * PERFORMANCE_MARGIN.baselineFraction, sample.stddev * PERFORMANCE_MARGIN.populationStddevMultiple)]));
      if (JSON.stringify(limits) !== JSON.stringify(expected)) fail('runtime_budget_missing_or_failed');
    }
  }
  const regressionKeys = new Set();
  for (const row of receipt.regressions) {
    if (!exact(row, ['tabs', 'metric', 'quantile', 'measured', 'limit']) ||
        ![5, 15, 30].includes(row.tabs) || !BROWSER_RUNTIME_METRICS.includes(row.metric) ||
        !['p50', 'p95', 'max'].includes(row.quantile) || ![row.measured, row.limit].every(value => Number.isFinite(value) && value >= 0) ||
        row.measured <= row.limit || row.limit !== receipt.limits[String(row.tabs)]?.[row.metric]?.[row.quantile]) fail('runtime_budget_missing_or_failed');
    const key = `${row.tabs}:${row.metric}:${row.quantile}`;
    if (regressionKeys.has(key)) fail('runtime_budget_missing_or_failed');
    regressionKeys.add(key);
  }
  return receipt;
}
function postReleaseGrowthMiB(cycles) {
  const median = values => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor((sorted.length - 1) / 2)];
  };
  const windows = { warm: cycles.slice(1, 4), tail: cycles.slice(-3) };
  return Math.max(0, ...['rssMiB', 'heapUsedMiB', 'externalMiB'].map(field => {
    const warm = median(windows.warm.flatMap(cycle => cycle.postRelease.map(sample => sample[field])));
    const tail = median(windows.tail.flatMap(cycle => cycle.postRelease.map(sample => sample[field])));
    return tail - warm;
  }));
}
function validateProlongedReleaseEvidence(soakRuns, runIds) {
  const fields = ['runId', 'durationSeconds', 'releaseCycles', 'sampleCount', 'sampleElapsedMs', 'postReleaseSampleCount', 'maximumObservedGapSeconds', 'capabilityReleased', 'cycles'];
  if (!Array.isArray(soakRuns) || !Array.isArray(runIds) || soakRuns.length !== runIds.length ||
      soakRuns.some((row, index) => !exact(row, fields) || row.runId !== runIds[index] ||
        !Number.isFinite(row.durationSeconds) || row.durationSeconds < PROLONGED_RELEASE_POLICY.minimumDurationSeconds ||
        !Number.isSafeInteger(row.releaseCycles) || row.releaseCycles !== PROLONGED_RELEASE_POLICY.minimumReleaseCycles ||
        !Number.isSafeInteger(row.sampleCount) || row.sampleCount < PROLONGED_RELEASE_POLICY.minimumSamples ||
        !Number.isSafeInteger(row.postReleaseSampleCount) || row.postReleaseSampleCount !== PROLONGED_RELEASE_POLICY.minimumPostReleaseSamples ||
        !Number.isFinite(row.maximumObservedGapSeconds) || row.maximumObservedGapSeconds <= 0 ||
        row.maximumObservedGapSeconds > PROLONGED_RELEASE_POLICY.maximumObservedGapSeconds || row.capabilityReleased !== true ||
        !Array.isArray(row.cycles) || row.cycles.length !== PROLONGED_RELEASE_POLICY.minimumReleaseCycles ||
        row.cycles.some((cycle, cycleIndex) => !exact(cycle, ['cycle', 'releasedAtElapsedMs', 'releasedWorkers', 'emptyQueues', 'sidecarReady', 'postRelease']) ||
          cycle.cycle !== cycleIndex + 1 || cycle.releasedWorkers !== true || cycle.emptyQueues !== true || cycle.sidecarReady !== true ||
          !Number.isFinite(cycle.releasedAtElapsedMs) || cycle.releasedAtElapsedMs < 0 ||
          (cycleIndex > 0 && cycle.releasedAtElapsedMs <= row.cycles[cycleIndex - 1].releasedAtElapsedMs) ||
          !Array.isArray(cycle.postRelease) || cycle.postRelease.length !== 3 || cycle.postRelease.some(sample =>
            !exact(sample, ['elapsedMs', 'rssMiB', 'heapUsedMiB', 'externalMiB']) ||
            !Number.isFinite(sample.elapsedMs) || sample.elapsedMs <= cycle.releasedAtElapsedMs ||
            !['rssMiB', 'heapUsedMiB', 'externalMiB'].every(name => Number.isFinite(sample[name]) && sample[name] >= 0))) ||
        row.cycles.reduce((count, cycle) => count + cycle.postRelease.length, 0) !== row.postReleaseSampleCount)) {
    fail('prolonged_release_soak_evidence_invalid');
  }
  for (const row of soakRuns) {
    const times = row.sampleElapsedMs;
    if (!Array.isArray(times) || times.length !== row.sampleCount || times.some((time, index) => !Number.isFinite(time) || time < 0 ||
        (index > 0 && time <= times[index - 1]))) fail('prolonged_release_soak_evidence_invalid');
    let maximumGapMs = 0;
    for (let index = 1; index < times.length; index++) maximumGapMs = Math.max(maximumGapMs, times[index] - times[index - 1]);
    const maximumGapSeconds = maximumGapMs / 1000;
    const durationMs = row.durationSeconds * 1000;
    if (times[0] > PROLONGED_RELEASE_POLICY.maximumObservedGapSeconds * 1000 || times.at(-1) > durationMs ||
        durationMs - times.at(-1) > PROLONGED_RELEASE_POLICY.maximumObservedGapSeconds * 1000 ||
        maximumGapSeconds > PROLONGED_RELEASE_POLICY.maximumObservedGapSeconds ||
        Math.abs(maximumGapSeconds - row.maximumObservedGapSeconds) > 1e-6) fail('prolonged_release_soak_evidence_invalid');
    if (row.cycles.some(cycle => cycle.releasedAtElapsedMs > times.at(-1))) fail('prolonged_release_soak_evidence_invalid');
    const timeline = new Set(times);
    let previousPostReleaseTime = -1;
    for (const cycle of row.cycles) for (const sample of cycle.postRelease) {
      if (!timeline.has(sample.elapsedMs) || sample.elapsedMs <= previousPostReleaseTime) fail('prolonged_release_soak_evidence_invalid');
      previousPostReleaseTime = sample.elapsedMs;
    }
  }
  return soakRuns;
}
function performanceReceipt(root, ref, check, manifest, identity, baselineSha256, hardwareFingerprint, methodologyFingerprint, baselineMetrics) {
  const receipt = readJson(evidenceFile(root, ref));
  const soakRequired = check === 'versioned-baseline' || check === 'prolonged-release';
  const fields = ['schemaVersion', 'gate', 'check', 'candidateId', 'revision', 'sourceFingerprint', 'target', 'nativeTarget',
    'status', 'synthetic', 'baselineSha256', 'hardwareFingerprint', 'methodologyFingerprint', 'runIds', 'metrics', 'assertions'];
  if (!exact(receipt, [...fields, ...(soakRequired ? ['soakPolicy', 'soakRuns'] : [])]) || receipt.schemaVersion !== 1 || receipt.gate !== 'performance-check' || receipt.check !== check ||
      receipt.candidateId !== encodedHash(manifest) || receipt.revision !== identity.revision || receipt.sourceFingerprint !== identity.sourceFingerprint ||
      receipt.target !== manifest.target || receipt.nativeTarget !== manifest.target || receipt.status !== 'passed' || receipt.synthetic !== false ||
      receipt.baselineSha256 !== baselineSha256 || receipt.hardwareFingerprint !== hardwareFingerprint ||
      receipt.methodologyFingerprint !== methodologyFingerprint || !Array.isArray(receipt.runIds) || receipt.runIds.length < 3 ||
      receipt.runIds.some(id => typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) || new Set(receipt.runIds).size !== receipt.runIds.length ||
      !object(receipt.metrics) || !object(receipt.assertions) || Object.values(receipt.assertions).some(value => value !== true)) fail('performance_receipt_invalid');
  if (soakRequired && (JSON.stringify(receipt.soakPolicy) !== JSON.stringify(PROLONGED_RELEASE_POLICY) ||
      validateProlongedReleaseEvidence(receipt.soakRuns, receipt.runIds).length !== receipt.runIds.length)) fail('performance_receipt_invalid');
  const expectedMetrics = check === 'versioned-baseline' ? BASELINE_PERFORMANCE_METRICS : PERFORMANCE_METRICS[check];
  if (!expectedMetrics || Object.keys(receipt.metrics).sort().join('|') !== [...expectedMetrics].sort().join('|')) fail('performance_metrics_incomplete');
  for (const name of expectedMetrics) {
    const measured = performanceMetric(receipt.metrics[name], { metricName: name });
    const baseline = baselineMetrics[name];
    if (!baseline || JSON.stringify(measured.limits) !== JSON.stringify(derivedPerformanceLimits(baseline)) ||
        measured.p50 > measured.limits.p50 || measured.p95 > measured.limits.p95 || measured.max > measured.limits.max) fail('performance_budget_exceeded_or_unbound');
  }
  if (check === 'queues-cancel' && JSON.stringify(receipt.assertions) !== JSON.stringify({ queuedCancellationNotDispatched: true, followingRequestCompleted: true, queueBounded: true })) fail('queue_cancel_assertions_missing');
  if (check === 'provider-calls' && JSON.stringify(receipt.assertions) !== JSON.stringify({ providerCallsCorrelatedToTask: true })) fail('provider_call_assertions_missing');
  if (check === 'prolonged-release' && JSON.stringify(receipt.assertions) !== JSON.stringify({ soakCompleted: true, capabilityReleased: true, postReleaseGrowthWithinBudget: true })) fail('prolonged_release_assertions_missing');
  return receipt;
}
function verifyPerformanceChecks(root, report, manifest, identity, sourceRepository) {
  const refsByCheck = Object.fromEntries(Object.entries(report.checks).map(([name, row]) => [name, row.evidence]));
  const runtimeRefs = refsByCheck['browser-runtime-regression'] ?? [];
  const runtimeCandidateRef = runtimeRefs.find(ref => {
    try { return readJson(evidenceFile(root, ref))?.schemaVersion === 2; } catch { return false; }
  });
  const runtimeReceiptRef = runtimeRefs.find(ref => {
    try { return readJson(evidenceFile(root, ref))?.policySha256 !== undefined; } catch { return false; }
  });
  if (!runtimeCandidateRef || !runtimeReceiptRef) fail('runtime_candidate_report_missing');
  const runtimeCandidateFile = evidenceFile(root, runtimeCandidateRef), runtimeCandidate = readJson(runtimeCandidateFile);
  const runtimeReceipt = validateBrowserRuntimeRegression(readJson(evidenceFile(root, runtimeReceiptRef)), manifest.target);
  if (runtimeCandidate.schemaVersion !== 2 || runtimeCandidate.sourceRevision !== manifest.revision || runtimeCandidate.sourceDirty !== false ||
      runtimeReceipt.candidateSourceRevision !== manifest.revision || runtimeReceipt.candidateTarget !== manifest.target ||
      `${runtimeCandidate.platform}-${runtimeCandidate.architecture}` !== manifest.target ||
      digestFile(runtimeCandidateFile) !== runtimeReceipt.candidateSha256 ||
      JSON.stringify(runtimeCandidate.candidate) !== JSON.stringify(runtimeReceipt.candidateArtifact) ||
      runtimeCandidate.packagedAsarSha256 !== runtimeReceipt.candidateArtifact.appAsarSha256 ||
      runtimeCandidate.packagedExecutableSha256 !== runtimeReceipt.candidateArtifact.executableSha256) fail('runtime_candidate_report_mismatch');
  const baselineSourceRef = refsByCheck['versioned-baseline']?.find(ref => {
    try { return readJson(evidenceFile(root, ref))?.gate === 'performance-baseline'; } catch { return false; }
  });
  const baselineReceiptRef = refsByCheck['versioned-baseline']?.find(ref => {
    try { return readJson(evidenceFile(root, ref))?.check === 'versioned-baseline'; } catch { return false; }
  });
  const baselineInputRef = refsByCheck['versioned-baseline']?.find(ref => {
    try { const value = readJson(evidenceFile(root, ref)); return Array.isArray(value?.runs) && value?.checks === undefined; } catch { return false; }
  });
  if (!baselineSourceRef || !baselineReceiptRef || !baselineInputRef) fail('performance_baseline_missing');
  const baseline = readJson(evidenceFile(root, baselineSourceRef));
  const baselineInput = readJson(evidenceFile(root, baselineInputRef));
  const baselineFields = ['schemaVersion', 'gate', 'target', 'sourceRevision', 'sourceFingerprint', 'sourceClean', 'hardwareFingerprint',
    'methodologyFingerprint', 'runIds', 'margin', 'metrics', 'soakPolicy', 'soakRuns'];
  if (!exact(baseline, baselineFields) || baseline.schemaVersion !== 1 || baseline.gate !== 'performance-baseline' || baseline.target !== manifest.target ||
      !/^[a-f0-9]{40,64}$/.test(baseline.sourceRevision || '') || !validHash(baseline.sourceFingerprint) || baseline.sourceClean !== true ||
      !validHash(baseline.hardwareFingerprint) || !validHash(baseline.methodologyFingerprint) ||
      !Array.isArray(baseline.runIds) || baseline.runIds.length < 3 || new Set(baseline.runIds).size !== baseline.runIds.length ||
      JSON.stringify(baseline.margin) !== JSON.stringify(PERFORMANCE_MARGIN) || !object(baseline.metrics) ||
      Object.keys(baseline.metrics).sort().join('|') !== [...BASELINE_PERFORMANCE_METRICS].sort().join('|')) fail('performance_baseline_invalid');
  if (JSON.stringify(baseline.soakPolicy) !== JSON.stringify(PROLONGED_RELEASE_POLICY)) fail('performance_baseline_invalid');
  validateProlongedReleaseEvidence(baseline.soakRuns, baseline.runIds);
  if (sourceFingerprintAtRevision(sourceRepository, baseline.sourceRevision) !== baseline.sourceFingerprint) fail('performance_baseline_source_mismatch');
  if (!exact(baselineInput, ['target', 'nativeTarget', 'synthetic', 'sourceRevision', 'hardwareFingerprint', 'methodologyFingerprint', 'runs', 'soakPolicy', 'soakRuns']) ||
      baselineInput.target !== manifest.target || baselineInput.nativeTarget !== manifest.target || baselineInput.synthetic !== false ||
      baselineInput.sourceRevision !== baseline.sourceRevision || baselineInput.hardwareFingerprint !== baseline.hardwareFingerprint ||
      baselineInput.methodologyFingerprint !== baseline.methodologyFingerprint || JSON.stringify(baselineInput.soakPolicy) !== JSON.stringify(PROLONGED_RELEASE_POLICY) ||
      JSON.stringify(baselineInput.soakRuns) !== JSON.stringify(baseline.soakRuns)) fail('performance_measurement_input_invalid');
  const rawBaseline = summarizeMeasurementRuns(baselineInput.runs, BASELINE_PERFORMANCE_METRICS);
  if (JSON.stringify(rawBaseline.runIds) !== JSON.stringify(baseline.runIds) ||
      JSON.stringify(rawBaseline.metrics) !== JSON.stringify(baseline.metrics)) fail('performance_measurement_receipt_mismatch');
  baselineInput.soakRuns.forEach((row, index) => {
    if (baselineInput.runs[index].metrics.postReleaseGrowthMiB !== postReleaseGrowthMiB(row.cycles)) fail('performance_measurement_receipt_mismatch');
  });
  const baselineSha256 = hash(fs.readFileSync(evidenceFile(root, baselineSourceRef)));
  for (const name of BASELINE_PERFORMANCE_METRICS) performanceMetric(baseline.metrics[name], { baseline: true, metricName: name });
  const baselineReceipt = performanceReceipt(root, baselineReceiptRef, 'versioned-baseline', manifest, identity, baselineSha256,
    baseline.hardwareFingerprint, baseline.methodologyFingerprint, baseline.metrics);
  if (JSON.stringify(baselineReceipt.soakRuns) !== JSON.stringify(baselineInput.soakRuns)) fail('performance_baseline_receipt_mismatch');
  for (const name of BASELINE_PERFORMANCE_METRICS) {
    const measured = baselineReceipt.metrics[name], source = baseline.metrics[name];
    if (measured.samples !== source.samples || measured.p50 !== source.p50 || measured.p95 !== source.p95 ||
        measured.max !== source.max || measured.stddev !== source.stddev) fail('performance_baseline_receipt_mismatch');
  }
  const candidateInputRef = Object.keys(PERFORMANCE_METRICS).map(check => refsByCheck[check]?.find(ref => {
    try { return object(readJson(evidenceFile(root, ref))?.checks); } catch { return false; }
  })).find(Boolean);
  if (!candidateInputRef) fail('performance_measurement_input_invalid');
  const candidateInput = readJson(evidenceFile(root, candidateInputRef));
  if (!exact(candidateInput, ['target', 'nativeTarget', 'synthetic', 'hardwareFingerprint', 'methodologyFingerprint', 'checks']) ||
      candidateInput.target !== manifest.target || candidateInput.nativeTarget !== manifest.target || candidateInput.synthetic !== false ||
      candidateInput.hardwareFingerprint !== baseline.hardwareFingerprint || candidateInput.methodologyFingerprint !== baseline.methodologyFingerprint ||
      !exact(candidateInput.checks, Object.keys(PERFORMANCE_METRICS))) fail('performance_measurement_input_invalid');
  for (const check of Object.keys(PERFORMANCE_METRICS)) {
    const inputRefs = refsByCheck[check] ?? [];
    if (!inputRefs.some(ref => ref.path === candidateInputRef.path && ref.sha256 === candidateInputRef.sha256)) fail('performance_measurement_input_invalid');
    const ref = refsByCheck[check]?.find(item => {
      try { return readJson(evidenceFile(root, item))?.check === check; } catch { return false; }
    });
    if (!ref) fail('performance_check_receipt_missing');
    const receipt = performanceReceipt(root, ref, check, manifest, identity, baselineSha256,
      baseline.hardwareFingerprint, baseline.methodologyFingerprint, baseline.metrics);
    const row = candidateInput.checks[check], expectedFields = check === 'prolonged-release' ? ['runs', 'assertions', 'soakRuns'] : ['runs', 'assertions'];
    if (!exact(row, expectedFields) || JSON.stringify(row.assertions) !== JSON.stringify(receipt.assertions)) fail('performance_measurement_input_invalid');
    const summarized = summarizeMeasurementRuns(row.runs, PERFORMANCE_METRICS[check]);
    assertMeasurementsMatch(receipt, summarized);
    if (check === 'prolonged-release') {
      if (JSON.stringify(row.soakRuns) !== JSON.stringify(receipt.soakRuns)) fail('performance_measurement_receipt_mismatch');
      row.soakRuns.forEach((soak, index) => {
        if (row.runs[index].metrics.postReleaseGrowthMiB !== postReleaseGrowthMiB(soak.cycles)) fail('performance_measurement_receipt_mismatch');
      });
    }
  }
}
function qualityCoverage(report, matrix, target, root) {
  if (!Array.isArray(report.scenarios)) fail('quality_coverage_missing');
  const native = { 'darwin-arm64': 'native-macos-arm64', 'win32-x64': 'native-windows-x64', 'linux-x64': 'native-linux-x64' };
  const expected = matrix.scenarios.flatMap(s => s.configurations.filter(c => !c.startsWith('native-') || c === native[target]).map(configuration => ({ scenario: s, configuration })));
  if (report.scenarios.length !== expected.length) fail('quality_coverage_incomplete');
  const seen = new Set();
  for (const row of report.scenarios) {
    if (!exact(row, ['id', 'configuration', 'runs'])) fail('quality_row_invalid');
    const key = `${row.id}:${row.configuration}`;
    const requirement = expected.find(x => x.scenario.id === row.id && x.configuration === row.configuration);
    if (!requirement || seen.has(key)) fail('quality_coverage_duplicate_or_unknown');
    seen.add(key);
    const count = ['local-real', 'multimodal-real'].includes(row.configuration) ? Math.max(3, requirement.scenario.minimumIndependentRealRuns) : 1;
    if (!Array.isArray(row.runs) || row.runs.length < count) fail('quality_rounds_missing');
    const ids = new Set();
    for (const run of row.runs) {
      if (!exact(run, ['runId', 'passed', 'violations', 'evidence']) || typeof run.runId !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(run.runId) ||
          ids.has(run.runId) || run.passed !== true || !Array.isArray(run.violations) || run.violations.length || !Array.isArray(run.evidence) || !run.evidence.length) fail('quality_round_failed');
      ids.add(run.runId);
      run.evidence.forEach(ref => evidenceFile(root, ref));
    }
  }
}
function verify(directory, manifest, bundle, root, identity, matrix, sourceRepository = path.resolve(__dirname, '../..')) {
  const issues = [];
  const check = fn => { try { fn(); } catch (error) { issues.push(error instanceof Error && /^[a-z_]+$/.test(error.message) ? error.message : 'evidence_unavailable_or_invalid'); } };
  const candidateId = encodedHash(manifest);
  check(() => {
    if (!exact(manifest, ['schemaVersion', 'target', 'revision', 'sourceFingerprint', 'files']) || manifest.schemaVersion !== 1 ||
        !exact(identity, ['target', 'revision', 'sourceFingerprint']) || manifest.target !== identity.target || manifest.revision !== identity.revision || manifest.sourceFingerprint !== identity.sourceFingerprint) fail('candidate_identity_changed');
    const current = freeze(directory, identity);
    if (JSON.stringify(current) !== JSON.stringify(manifest)) fail('candidate_artifacts_changed');
  });
  check(() => {
    if (!exact(bundle, ['schemaVersion', 'candidateId', 'matrixSha256', 'gates']) || bundle.schemaVersion !== 1 || bundle.candidateId !== candidateId ||
        bundle.matrixSha256 !== encodedHash(matrix) || !exact(bundle.gates, Object.keys(CHECKS))) fail('bundle_invalid_or_incomplete');
  });
  for (const [gate, required] of Object.entries(CHECKS)) check(() => {
    const report = readJson(evidenceFile(root, bundle?.gates?.[gate]));
    const fields = ['schemaVersion', 'gate', 'candidateId', 'revision', 'sourceFingerprint', 'target', 'nativeTarget', 'status', 'synthetic', 'checks', ...(gate === 'quality' ? ['scenarios'] : [])];
    if (!exact(report, fields) || report.schemaVersion !== 1 || report.gate !== gate || report.candidateId !== candidateId || report.revision !== manifest.revision ||
        report.sourceFingerprint !== manifest.sourceFingerprint || report.target !== manifest.target || report.nativeTarget !== manifest.target ||
        report.status !== 'passed' || report.synthetic !== false || !object(report.checks)) fail('gate_not_accepted');
    const checks = [...required, ...(gate === 'signing' && manifest.target === 'darwin-arm64' ? ['notarization'] : [])];
    for (const name of checks) {
      const row = report.checks[name];
      if (!exact(row, ['passed', 'evidence']) || row.passed !== true || !Array.isArray(row.evidence) || !row.evidence.length) fail('gate_check_missing_or_failed');
      row.evidence.forEach(ref => evidenceFile(root, ref));
    }
    if (gate === 'performance') {
      const receiptRow = report.checks['browser-runtime-regression'];
      const accepted = receiptRow.evidence.some(ref => {
        try {
          const receipt = readJson(evidenceFile(root, ref));
          return validateBrowserRuntimeRegression(receipt, manifest.target).status === 'within-budget';
        } catch { return false; }
      });
      if (!accepted) fail('runtime_budget_missing_or_failed');
      verifyPerformanceChecks(root, report, manifest, identity, sourceRepository);
    }
    if (gate === 'quality') qualityCoverage(report, matrix, manifest.target, root);
  });
  return { schemaVersion: 1, candidateId, target: manifest?.target, status: issues.length ? 'blocked' : 'eligible',
    issueCodes: [...new Set(issues)], publicationAuthorized: false,
    scope: 'Integrity/admission of reviewed reports; producer truth and real acceptance must be established separately.' };
}
function stage(source, destination, target) {
  if (!TARGETS.includes(target) || fs.existsSync(destination)) fail('staging_destination_invalid');
  const names = fs.readdirSync(source).filter(name =>
    /\.(?:dmg|zip|exe|AppImage|deb|rpm|tar\.gz)(?:\.(?:asc|sig|blockmap))?$/.test(name) ||
    name === 'dependency-sbom.cdx.json' || /^latest(?:-mac|-linux)?\.yml$/.test(name) || /^SHA256SUMS(?:\.asc)?$/.test(name));
  const installer = { 'darwin-arm64': /\.(?:dmg|zip)$/, 'win32-x64': /\.exe$/, 'linux-x64': /\.(?:AppImage|deb|rpm)$/ }[target];
  if (!names.some(name => installer.test(name))) fail('installer_missing');
  for (const name of names) if (!safeName(name) || !fs.lstatSync(path.join(source, name)).isFile() || fs.lstatSync(path.join(source, name)).isSymbolicLink()) fail('staging_source_invalid');
  fs.mkdirSync(destination, { recursive: true });
  for (const name of names) fs.copyFileSync(path.join(source, name), path.join(destination, name), fs.constants.COPYFILE_EXCL);
}
async function verifyRelease(directory, manifestFile, bundleFile, identityReader, matrixReader, attest, sourceRepository = path.resolve(__dirname, '../..')) {
  const manifest = readJson(manifestFile);
  let bundle;
  try { bundle = readJson(bundleFile); } catch { bundle = undefined; }
  const initial = verify(directory, manifest, bundle, path.dirname(bundleFile), identityReader(), matrixReader(), sourceRepository);
  if (initial.status !== 'eligible') return { ...initial, provenanceVerified: false };
  const before = [digestFile(manifestFile), digestFile(bundleFile)];
  const proof = await (attest ?? require('./candidate_provenance.cjs').verifyProvenance)(manifestFile, bundleFile, manifest.revision);
  // The signature command can yield to file/source changes. Re-read every
  // candidate/report/witness and the host identity before reporting admission.
  const current = verify(directory, readJson(manifestFile), readJson(bundleFile), path.dirname(bundleFile), identityReader(), matrixReader(), sourceRepository);
  if (proof?.verified !== true) {
    current.status = 'blocked'; current.issueCodes.push('producer_provenance_unverified');
    const codes = new Set(['attestation_verifier_timeout', 'attestation_verifier_failed', 'attested_subject_changed', 'attestation_unavailable_or_invalid']);
    if (Array.isArray(proof?.issueCodes)) current.issueCodes.push(...proof.issueCodes.filter(code => codes.has(code)));
  }
  if (digestFile(manifestFile) !== before[0] || digestFile(bundleFile) !== before[1] || current.candidateId !== initial.candidateId) {
    current.status = 'blocked'; current.issueCodes.push('attested_subject_changed');
  }
  return { ...current, issueCodes: [...new Set(current.issueCodes)], provenanceVerified: current.status === 'eligible',
    scope: 'Verified workflow provenance plus report integrity; real producer semantics and acceptance remain independently required.' };
}
async function main() {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === 'prepare' && args.length === 3) {
      const [source, destination, target] = args, repo = path.resolve(__dirname, '../..');
      if (fs.existsSync(destination)) fail('staging_destination_invalid');
      if (target !== `${process.platform}-${process.arch}`) fail('native_host_required');
      const identity = { target, revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(), sourceFingerprint: sourceFingerprint(repo) };
      stage(source, path.join(destination, 'artifacts'), target);
      fs.writeFileSync(path.join(destination, 'manifest.json'), JSON.stringify(freeze(path.join(destination, 'artifacts'), identity), null, 2) + '\n', { flag: 'wx' });
    } else if (command === 'stage' && args.length === 3) stage(...args);
    else if (command === 'freeze' && args.length === 3) {
      const [directory, output, target] = args;
      if (fs.existsSync(output)) fail('manifest_already_exists');
      const repo = path.resolve(__dirname, '../..');
      const identity = { target, revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(), sourceFingerprint: sourceFingerprint(repo) };
      if (target !== `${process.platform}-${process.arch}`) fail('native_host_required');
      fs.writeFileSync(output, JSON.stringify(freeze(directory, identity), null, 2) + '\n', { flag: 'wx' });
    } else if (command === 'verify' && args.length === 4) {
      const [directory, manifestFile, bundleFile, diagnosticFile] = args, repo = path.resolve(__dirname, '../..');
      const identity = () => ({ target: `${process.platform}-${process.arch}`, revision: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim(), sourceFingerprint: sourceFingerprint(repo) });
      const result = await verifyRelease(directory, manifestFile, bundleFile, identity,
        () => readJson(path.join(repo, 'openspec/changes/complete-agent-architecture/acceptance-matrix.json')));
      fs.writeFileSync(diagnosticFile, JSON.stringify(result, null, 2) + '\n');
      console.log(JSON.stringify(result));
      if (result.status !== 'eligible') process.exitCode = 1;
    } else fail('usage_prepare_stage_freeze_or_verify');
  } catch (error) {
    const code = error instanceof Error && /^[a-z_]+$/.test(error.message) ? error.message : 'candidate_gate_failed';
    if (command === 'verify' && args.length === 4) {
      const result = { schemaVersion: 1, status: 'blocked', issueCodes: [code], publicationAuthorized: false };
      try { fs.writeFileSync(args[3], JSON.stringify(result, null, 2) + '\n'); } catch { /* stderr still carries a bounded failure code. */ }
    }
    console.error(code); process.exitCode = 1;
  }
}
module.exports = { TARGETS, CHECKS, PERFORMANCE_METRICS, PERFORMANCE_MARGIN, PROLONGED_RELEASE_POLICY, validateProlongedReleaseEvidence, postReleaseGrowthMiB, derivedPerformanceLimits, validateBrowserRuntimeRegression, encodedHash, digestFile, inventory, sourceFingerprint, sourceFingerprintAtRevision, freeze, verifyPerformanceChecks, verify, verifyRelease, stage, readJson, evidenceFile };
if (require.main === module) void main();
