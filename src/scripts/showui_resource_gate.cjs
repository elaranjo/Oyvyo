/* Local SDK-component regression policy, not release admission or quality.
 * Caller pins sealed dataset digests. Signed producer provenance and broader
 * coverage remain separate gates. No model execution, download or publication. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const validHash = s => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
function stats(values) {
  assert(values.length && values.every(v => Number.isFinite(v) && v >= 0), 'invalid_measurements');
  const v = [...values].sort((a, b) => a - b), mean = v.reduce((a, b) => a + b, 0) / v.length;
  return { n: v.length, p50: v[Math.ceil(v.length * .5) - 1], p95: v[Math.ceil(v.length * .95) - 1], max: v.at(-1), stddev: Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / v.length) };
}
// Fixed dimensions cannot be removed by a candidate or policy file. Cold CPU
// is deliberately not admissible: new worker lacks the initial endpoint.
const DIMENSIONS = Object.freeze([
  ...['cold-worker', 'warm-worker'].flatMap(phase => ['elapsedMs', 'observedRssPeakMiB', 'observedWorkerRssPeakMiB', 'statusMs'].map(metric => ({ phase, metric, floor: metric === 'statusMs' ? 200 : 0 }))),
  { phase: 'warm-worker', metric: 'cpuPercent', floor: 0 },
  { phase: 'release', metric: 'elapsedMs', floor: 200 },
]);
const key = d => d.phase + '.' + d.metric;
function measurements(dataset) {
  assert(dataset && Array.isArray(dataset.runs) && dataset.runs.length === 3, 'three_rounds_required');
  assert(dataset.environment?.architecture === 'arm64' && dataset.environment?.system === 'macOS', 'native_environment_required');
  const ids = new Set(), series = Object.fromEntries(DIMENSIONS.map(d => [key(d), []])); let host;
  for (const run of dataset.runs) {
    assert(run.passed === true && run.normalNativeExit === true && run.profileRemovedAfterExit === true && run.frozenInputsUnchanged === true && same(run.remainingOwnedPids, []), 'run_not_accepted');
    assert(run.panelOpenDidNotLoadVision === true && run.workerGoneBeforeSidecarExit === true && run.layaGoldenBefore === true && run.layaGoldenAfter === true, 'lifecycle_missing');
    assert(run.actualSdkNativeShowuiLaya === true && run.actualBrowserOrMainUi === false && run.qualityAssessed === false && run.samplingIntervalMs === 200, 'scope_incompatible');
    assert(run.host?.platform === 'darwin' && run.host?.arch === 'arm64' && run.host?.node && run.host?.cpu && Number.isSafeInteger(run.host?.logicalCores) && run.host.logicalCores > 0 && Number.isFinite(run.host.totalMemoryMiB) && run.host.totalMemoryMiB > 0, 'host_invalid');
    if (host) assert(same(run.host, host), 'mixed_hosts'); else host = run.host;
    assert(Array.isArray(run.phases) && same(run.phases.map(p => p.kind), ['cold-worker', 'warm-worker', 'warm-worker']), 'phase_coverage_missing');
    const pid = run.phases[0].workerPid; assert(Number.isSafeInteger(pid) && pid > 0 && !ids.has(pid), 'independent_workers_required'); ids.add(pid);
    for (const p of run.phases) {
      assert(p.workerPid === pid && p.nonemptyGroundingOutput === true && validHash(p.answerSha256) && Number.isInteger(p.resourceSamples) && p.resourceSamples >= 2, 'inference_evidence_missing');
      assert(p.elapsedMs > 0 && p.observedRssPeakMiB > 0 && p.observedWorkerRssPeakMiB > 0 && p.observedWorkerRssPeakMiB <= p.observedRssPeakMiB, 'resource_values_invalid');
      const c = p.endpointCpu?.cpuCoverage;
      assert(c && c.counterRegressions === 0 && c.unmatchedProcesses === (p.kind === 'cold-worker' ? 1 : 0) && c.matchedProcesses > 0, 'cpu_coverage_incompatible');
      assert(Array.isArray(p.statusProbes) && p.statusProbes.length && p.statusProbes.every(q => q.state === 'ready' && typeof q.pendingAtEnd === 'boolean' && Number.isFinite(q.elapsedMs) && q.elapsedMs >= 0), 'status_evidence_missing');
      const contained = p.statusProbes.filter(q => q.pendingAtEnd); assert(contained.length, 'contained_status_required');
      for (const d of DIMENSIONS.filter(d => d.phase === p.kind)) {
        if (d.metric === 'statusMs') series[key(d)].push(...contained.map(q => q.elapsedMs));
        else series[key(d)].push(d.metric === 'cpuPercent' ? p.endpointCpu.cpuPercent : p[d.metric]);
      }
    }
    series['release.elapsedMs'].push(run.closedPanelReleaseMs);
  }
  return { host, environment: dataset.environment, protocol: dataset.protocol, metrics: Object.fromEntries(Object.entries(series).map(([k, v]) => [k, stats(v)])) };
}
function load(root, sealSha256) {
  assert(validHash(sealSha256), 'seal_digest_required');
  const file = path.join(root, 'validation.json'); assert(fs.lstatSync(file).isFile() && !fs.lstatSync(file).isSymbolicLink(), 'seal_file_invalid'); const bytes = fs.readFileSync(file); assert(hash(bytes) === sealSha256, 'seal_integrity');
  const seal = JSON.parse(bytes); assert(seal.schemaVersion === 1 && seal.acceptance === 'not-attested' && Array.isArray(seal.completedThisIncrement) && seal.completedThisIncrement.length === 0, 'seal_scope_invalid');
  function pinned(name) {
    const absolute = path.resolve(root, name); let current = path.resolve(root); for (const part of name.split('/')) { current = path.join(current, part); assert(!fs.lstatSync(current).isSymbolicLink(), 'dataset_symlink'); } assert(fs.lstatSync(absolute).isFile(), 'dataset_not_regular'); const bytes = fs.readFileSync(absolute);
    // Sealed datasets may move with a checkout. Preserve their directory name
    // and relative file identity; never silently choose an ambiguous suffix.
    const suffix = '/' + path.basename(path.resolve(root)) + '/' + name;
    const refs = Object.keys(seal.evidenceSha256 ?? {}).filter(p => path.resolve(p) === absolute || p.replace(/\\/g, '/').endsWith(suffix));
    assert(refs.length === 1 && seal.evidenceSha256[refs[0]] === hash(bytes), 'dataset_integrity'); return JSON.parse(bytes);
  }
  const runs = [1, 2, 3].map(n => pinned(`round-${n}/results.json`));
  assert(seal.compiledSha256 && Object.keys(seal.compiledSha256).length && Object.values(seal.compiledSha256).every(validHash), 'compiled_identity_missing');
  for (const run of runs) for (const [p, h] of Object.entries(seal.compiledSha256)) assert(run.frozenSha256?.[p] === h, 'compiled_identity_mismatch');
  const environment = pinned('environment.json'), artifacts = pinned('artifacts-after.json');
  const producer = runs[0].frozenSha256; const find = suffix => {
    const entries = Object.entries(producer).filter(([p]) => p.endsWith(suffix)); assert(entries.length === 1 && validHash(entries[0][1]), 'protocol_identity_missing'); return entries[0][1];
  };
  const protocol = { producer: find('/src/scripts/benchmark_showui_resources.cjs'), helper: find('/src/scripts/browser_benchmark_process.cjs'), png: find('/tests/fixtures/showui-red-action-button.png'), runtimes: artifacts.runtimeSha256, models: artifacts.modelPins };
  assert(artifacts.originalModelsMetadataRuntimesUnchanged === true, 'artifacts_not_preserved');
  assert(Object.keys(protocol.models ?? {}).length >= 5 && Object.keys(protocol.runtimes ?? {}).length >= 2 && Object.values(protocol.models).every(validHash) && Object.values(protocol.runtimes).every(validHash), 'model_runtime_identity_missing');
  for (const run of runs) for (const suffix of ['/src/scripts/benchmark_showui_resources.cjs', '/src/scripts/browser_benchmark_process.cjs', '/tests/fixtures/showui-red-action-button.png']) assert(Object.entries(run.frozenSha256).some(([p, h]) => p.endsWith(suffix) && h === find(suffix)), 'mixed_protocols');
  return { runs, environment, protocol, sealSha256 };
}
function policy(baseline) {
  assert(validHash(baseline.sealSha256), 'baseline_digest_required'); const observed = measurements(baseline);
  return { schemaVersion: 1, scope: 'macos-arm64-sdk-showui-component', baselineSealSha256: baseline.sealSha256,
    method: 'p95+max(20%p95,3populationStddev,instrumentFloor); fixed before candidate comparison; provisional small-sample local guard',
    dimensions: Object.fromEntries(DIMENSIONS.map(d => { const s = observed.metrics[key(d)]; return [key(d), { p50: s.p50 + Math.max(.2 * s.p50, 3 * s.stddev, d.floor), p95: s.p95 + Math.max(.2 * s.p95, 3 * s.stddev, d.floor), max: s.max + Math.max(.2 * s.max, 3 * s.stddev, d.floor) }]; })),
    releaseAcceptance: false };
}
function compare(baseline, candidate, limits) {
  try {
    assert(validHash(candidate?.sealSha256), 'candidate_digest_required'); assert(same(policy(baseline), limits), 'policy_changed'); const a = measurements(baseline), b = measurements(candidate);
    assert(same(a.host, b.host) && same(a.environment, b.environment) && same(a.protocol, b.protocol), 'environment_or_protocol_incompatible');
    const regressions = [];
    for (const d of DIMENSIONS) for (const q of ['p50', 'p95', 'max']) if (b.metrics[key(d)][q] > limits.dimensions[key(d)][q]) regressions.push({ dimension: key(d), quantile: q, measured: b.metrics[key(d)][q], limit: limits.dimensions[key(d)][q] });
    return { schemaVersion: 1, status: regressions.length ? 'regression' : 'within-baseline', regressions, baselineSealSha256: baseline.sealSha256, candidateSealSha256: candidate.sealSha256, replayOnly: baseline.sealSha256 === candidate.sealSha256, releaseAcceptance: false, publicationAuthorized: false, scope: limits.scope, metrics: b.metrics, excluded: ['cold CPU incomplete', 'browser/main UI', 'long session', 'other platforms', 'quality/signing/install'] };
  } catch (e) { return { schemaVersion: 1, status: 'incompatible', issue: String(e.message).split('\n')[0], releaseAcceptance: false, publicationAuthorized: false }; }
}
if (require.main === module) {
  try {
    const [command, baselineDir, baselineDigest, ...args] = process.argv.slice(2), baseline = load(baselineDir, baselineDigest);
    if (command === 'policy' && args.length === 1) fs.writeFileSync(args[0], JSON.stringify(policy(baseline), null, 2) + '\n', { flag: 'wx' });
    else {
      assert(command === 'compare' && args.length === 4, 'arguments_invalid');
      const [candidateDir, candidateDigest, policyFile, output] = args; const result = compare(baseline, load(candidateDir, candidateDigest), JSON.parse(fs.readFileSync(policyFile)));
      fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' }); if (result.status !== 'within-baseline') process.exitCode = 1;
    }
  } catch { console.error('resource_gate_input_invalid'); process.exitCode = 1; }
}
module.exports = { stats, measurements, load, policy, compare, DIMENSIONS };
