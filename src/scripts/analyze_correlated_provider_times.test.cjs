const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { correlate } = require('./analyze_correlated_provider_times.cjs');

test('correlates the selected reports from the compact fixture outside the checkout', () => {
  const script = path.join(__dirname, 'analyze_correlated_provider_times.cjs');
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-correlated-summary-'));
  try {
    const result = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);

    const report = JSON.parse(result.stdout);
    assert.equal(report.runs.length, 3);
    assert.ok(report.runs.every(run => /^[a-f0-9]{64}$/.test(run.sha256)));
    assert.ok(report.runs.every(run => run.matched.length > 0));
    assert.equal(fs.readdirSync(cwd).length, 0);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test('correlates one successful request and excludes ambiguous, rejected and impossible timings', () => {
  const report = { sidecarRequestMetrics: {
    entries: [
      { requestSequence: 1, category: 'provider', purpose: 'intent', outcome: 'resolved', durationMs: 102 },
      { requestSequence: 2, category: 'provider', outcome: 'resolved', durationMs: 40 },
      { requestSequence: 3, category: 'planning', outcome: 'rejected', durationMs: 90 },
      { requestSequence: 4, category: 'provider', outcome: 'resolved', durationMs: 5 },
    ],
    transport: [
      { requestSequence: 1, outcome: 'ok', durationMs: 100 },
      { requestSequence: 2, outcome: 'ok', durationMs: 30 },
      { requestSequence: 2, outcome: 'ok', durationMs: 20 },
      { requestSequence: 3, outcome: 'ok', durationMs: 80 },
      { requestSequence: 4, outcome: 'ok', durationMs: 6 },
      { requestSequence: 999, outcome: 'ok', durationMs: 1 },
    ] } };
  const result = correlate(report);
  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0].outsideTransportMs, 2);
  assert.equal(result.excluded.length, 5);
  assert.equal(result.sumMatchedTransportMs, 100);
});

test('aggregates multiple safe provider transports within one logical request without calling their sum wall time', () => {
  const result = correlate({ sidecarRequestMetrics: {
    entries: [{ requestSequence: 65, category: 'planning', purpose: 'task_reasoning', outcome: 'resolved', durationMs: 103409 }],
    transport: [
      { requestSequence: 65, outcome: 'ok', durationMs: 9652, planningPhase: 'external_planning', prompt: 'PRIVATE' },
      { requestSequence: 65, outcome: 'ok', durationMs: 27049, planningPhase: 'external_assistance_review', response: 'PRIVATE' },
      { requestSequence: 65, outcome: 'ok', durationMs: 8522, planningPhase: 'external_planning' },
      { requestSequence: 65, outcome: 'ok', durationMs: 16142, planningPhase: 'external_assistance_review' },
      { requestSequence: 65, outcome: 'ok', durationMs: 42002, planningPhase: 'external_planning' },
    ] } });
  assert.deepEqual(result.aggregated, [{ requestSequence: 65, category: 'planning', purpose: 'task_reasoning',
    requestOutcome: 'resolved', requestMs: 103409, transportCount: 5, transportDurationSumMs: 103367,
    longestTransportMs: 42002, outcomes: ['ok', 'ok', 'ok', 'ok', 'ok'],
    phaseDurationSumsMs: { external_planning: 60176, external_assistance_review: 43191 },
    unclassifiedTransportCount: 0, durationSumExceedsRequest: false }]);
  assert.equal(result.matched.length, 0);
});

test('flags overlapping or otherwise non-additive transport durations instead of subtracting them', () => {
  const result = correlate({ sidecarRequestMetrics: {
    entries: [{ requestSequence: 7, category: 'planning', outcome: 'resolved', durationMs: 20 }],
    transport: [{ requestSequence: 7, outcome: 'ok', durationMs: 15 }, { requestSequence: 7, outcome: 'ok', durationMs: 10 }],
  } });
  assert.equal(result.aggregated[0].durationSumExceedsRequest, true);
  assert.equal(result.aggregated[0].transportDurationSumMs, 25);
  assert.equal(result.aggregated[0].unclassifiedTransportCount, 2);
});
