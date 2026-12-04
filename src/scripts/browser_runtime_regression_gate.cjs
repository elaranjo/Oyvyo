/* Fail-closed local regression guard for the packaged browser benchmark.
 * It compares like-for-like native reports and never treats this component
 * benchmark as complete agent/release acceptance. */
const fs = require('node:fs');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const SCENARIOS = [5, 15, 30];
const METRICS = ['startupMs', 'tabOpenMs', 'tabSwitchMs', 'tabCloseMs', 'rssMb', 'cpuPercent', 'openHandles'];
const MARGIN = Object.freeze({ baselineFraction: 0.20, populationStddevMultiple: 3 });
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const validHash = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function safeReport(report, { baseline = false } = {}) {
  assert(report && report.schemaVersion === 2, 'report_schema_unsupported');
  assert(['darwin', 'win32', 'linux'].includes(report.platform) && typeof report.architecture === 'string', 'target_missing');
  assert(/^[a-f0-9]{40,64}$/.test(report.sourceRevision || '') && validHash(report.packagedAsarSha256), 'candidate_identity_missing');
  assert(report.candidate && Object.keys(report.candidate).sort().join('|') === ['appAsarSha256', 'asarSha256', 'executableSha256', 'sidecarSha256'].sort().join('|') &&
    [report.candidate.appAsarSha256, report.candidate.asarSha256, report.candidate.executableSha256, report.candidate.sidecarSha256].every(validHash) &&
    report.candidate.appAsarSha256 === report.packagedAsarSha256 && report.candidate.asarSha256 === report.packagedAsarSha256 &&
    report.candidate.executableSha256 === report.packagedExecutableSha256, 'candidate_package_identity_invalid');
  assert(report.sourceDirty === false, 'source_not_clean');
  assert(Number.isSafeInteger(report.repetitions) && report.repetitions >= 3, 'three_independent_runs_required');
  assert(report.operatingSystem && typeof report.operatingSystem.name === 'string' && typeof report.operatingSystem.version === 'string', 'os_identity_missing');
  assert(typeof report.cpuModel === 'string' && report.cpuModel.length > 0 && Number.isSafeInteger(report.cpuLogicalCores) && report.cpuLogicalCores > 0 &&
    Number.isFinite(report.memoryTotalMb) && report.memoryTotalMb > 0, 'hardware_identity_missing');
  assert(report.browserBuild && typeof report.browserBuild.product === 'string' && typeof report.browserBuild.protocolVersion === 'string', 'browser_build_missing');
  assert(report.methodology && typeof report.methodology === 'object' && !Array.isArray(report.methodology), 'methodology_missing');
  assert(Array.isArray(report.scenarios), 'scenarios_missing');
  const byTabs = new Map(report.scenarios.map(scenario => [scenario.tabs, scenario]));
  for (const tabs of SCENARIOS) {
    const scenario = byTabs.get(tabs);
    assert(scenario, `scenario_${tabs}_tabs_missing`);
    for (const name of METRICS) {
      const d = scenario[name];
      // A candidate must not satisfy a multi-run declaration with a single
      // observed sample for one of its metrics. Baselines need three samples
      // to derive a minimally useful variance estimate; candidates need at
      // least one sample per declared independent repetition.
      const minimumSamples = baseline ? 3 : report.repetitions;
      const metricCode = name.toLowerCase();
      assert(d && Number.isSafeInteger(d.samples) && d.samples >= minimumSamples, `metric_samples_missing_${tabs}_${metricCode}`);
      assert(['p50', 'p95', 'max', 'stddev'].every(field => Number.isFinite(d[field]) && d[field] >= 0), `metric_invalid_${tabs}_${metricCode}`);
      assert(d.p50 <= d.p95 && d.p95 <= d.max, `metric_order_invalid_${tabs}_${name}`);
    }
  }
  return byTabs;
}

function compatible(baseline, candidate) {
  for (const key of ['platform', 'architecture', 'operatingSystem', 'osRelease', 'cpuModel', 'cpuLogicalCores', 'memoryTotalMb', 'browserBuild', 'methodology']) {
    assert(same(baseline[key], candidate[key]), `comparison_incompatible_${key.toLowerCase()}`);
  }
  assert(baseline.repetitions === candidate.repetitions, 'comparison_incompatible_repetitions');
  const baselineScenarios = new Map(baseline.scenarios.map(scenario => [scenario.tabs, scenario]));
  const candidateScenarios = new Map(candidate.scenarios.map(scenario => [scenario.tabs, scenario]));
  for (const tabs of SCENARIOS) for (const name of METRICS) {
    assert(baselineScenarios.get(tabs)[name].samples === candidateScenarios.get(tabs)[name].samples,
      `comparison_incompatible_sample_count_${tabs}_${name.toLowerCase()}`);
  }
}

function makePolicy(baseline, baselineBytes) {
  const data = safeReport(baseline, { baseline: true });
  const baselineMetrics = {}, limits = {};
  for (const tabs of SCENARIOS) {
    baselineMetrics[tabs] = {};
    limits[tabs] = {};
    for (const name of METRICS) {
      const metric = data.get(tabs)[name];
      baselineMetrics[tabs][name] = { samples: metric.samples, p50: metric.p50, p95: metric.p95, max: metric.max, stddev: metric.stddev };
      const margin = quantile => Math.max(metric[quantile] * MARGIN.baselineFraction, metric.stddev * MARGIN.populationStddevMultiple);
      limits[tabs][name] = {
        p50: metric.p50 + margin('p50'),
        p95: metric.p95 + margin('p95'),
        max: metric.max + margin('max'),
      };
    }
  }
  return { schemaVersion: 1, scope: 'packaged-browser-runtime-native', baselineSha256: sha256(baselineBytes), target: `${baseline.platform}-${baseline.architecture}`,
    host: { operatingSystem: baseline.operatingSystem, osRelease: baseline.osRelease, cpuModel: baseline.cpuModel, cpuLogicalCores: baseline.cpuLogicalCores, memoryTotalMb: baseline.memoryTotalMb },
    browserBuild: baseline.browserBuild, methodology: baseline.methodology, margin: MARGIN, baselineMetrics, limits,
    limitations: ['Three baseline repetitions make p95 a small-sample guard, not a reliable tail estimate.', 'This budget covers tab/runtime/resource metrics only; agent quality, provider delivery, queue cancellation and prolonged release require separate evidence.'] };
}

function validateBaseline(baseline, baselineBytes, expectedTarget) {
  let policy;
  try { policy = makePolicy(baseline, baselineBytes); }
  catch (error) {
    const reason = error instanceof Error && /^[a-z0-9_]+$/.test(error.message) ? error.message : 'invalid';
    throw new Error(reason.startsWith('baseline_') ? reason : `baseline_${reason}`);
  }
  assert(policy.target === expectedTarget, 'baseline_target_mismatch');
  return { schemaVersion: 1, status: 'valid', scope: policy.scope, target: policy.target,
    baselineSha256: policy.baselineSha256, sourceRevision: baseline.sourceRevision,
    releaseAcceptance: false, publicationAuthorized: false };
}

function compare(baseline, baselineBytes, candidate, candidateBytes, policy) {
  try {
    const a = safeReport(baseline, { baseline: true }), b = safeReport(candidate);
    compatible(baseline, candidate);
    assert(policy && policy.schemaVersion === 1 && policy.scope === 'packaged-browser-runtime-native' && policy.baselineSha256 === sha256(baselineBytes), 'baseline_policy_mismatch');
    assert(policy.target === `${candidate.platform}-${candidate.architecture}`, 'policy_target_mismatch');
    assert(same(policy, makePolicy(baseline, baselineBytes)), 'policy_not_frozen_from_baseline');
    const regressions = [];
    for (const tabs of SCENARIOS) for (const name of METRICS) for (const quantile of ['p50', 'p95', 'max']) {
      const measured = b.get(tabs)[name][quantile], limit = policy.limits[tabs][name][quantile];
      if (measured > limit) regressions.push({ tabs, metric: name, quantile, measured, limit });
    }
    return { schemaVersion: 1, status: regressions.length ? 'regression' : 'within-budget', regressions,
      candidateTarget: `${candidate.platform}-${candidate.architecture}`, candidateSourceRevision: candidate.sourceRevision,
      candidateArtifact: candidate.candidate,
      baselineSha256: sha256(baselineBytes), candidateSha256: sha256(candidateBytes), target: policy.target,
      policySha256: sha256(Buffer.from(JSON.stringify(policy))), policy, margin: policy.margin, limits: policy.limits,
      publicationAuthorized: false, releaseAcceptance: false, scope: policy.scope,
      notes: policy.limitations };
  } catch (error) {
    return { schemaVersion: 1, status: 'blocked', issue: error instanceof Error && /^[a-z0-9_]+$/.test(error.message) ? error.message : 'input_invalid', publicationAuthorized: false, releaseAcceptance: false };
  }
}

function read(file) {
  try {
    const bytes = fs.readFileSync(file);
    return { bytes, report: JSON.parse(bytes.toString('utf8')) };
  } catch {
    throw new Error('baseline_unavailable_or_invalid');
  }
}
function writeNew(file, value) { fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, { flag: 'wx' }); }

if (require.main === module) {
  let command, args = [];
  try {
    [command, ...args] = process.argv.slice(2);
    const [baselineFile, ...commandArgs] = args;
    args = commandArgs;
    const baseline = read(baselineFile);
    if (command === 'validate' && args.length === 1) {
      const result = validateBaseline(baseline.report, baseline.bytes, args[0]);
      console.log(JSON.stringify(result));
    } else if (command === 'freeze' && args.length === 1) writeNew(args[0], makePolicy(baseline.report, baseline.bytes));
    else if (command === 'compare' && args.length === 2) {
      const candidate = read(args[0]), policy = makePolicy(baseline.report, baseline.bytes);
      const result = compare(baseline.report, baseline.bytes, candidate.report, candidate.bytes, policy);
      writeNew(args[1], result);
      console.log(JSON.stringify({ status: result.status, issue: result.issue, regressions: result.regressions?.length ?? 0, target: result.target }));
      if (result.status !== 'within-budget') process.exitCode = 1;
    } else throw new Error('usage_invalid');
  } catch (error) {
    const issue = error instanceof Error && /^[a-z0-9_]+$/.test(error.message) ? error.message : 'runtime_budget_input_invalid';
    if (command === 'compare' && args.length === 2) {
      try { writeNew(args[1], { schemaVersion: 1, status: 'blocked', issue: issue === 'runtime_budget_input_invalid' ? 'baseline_unavailable_or_invalid' : issue, publicationAuthorized: false, releaseAcceptance: false }); }
      catch { /* Preserve the closed code on stderr if the diagnostic path cannot be written. */ }
    }
    console.error(issue);
    process.exitCode = 1;
  }
}
module.exports = { SCENARIOS, METRICS, MARGIN, safeReport, makePolicy, validateBaseline, compare };
