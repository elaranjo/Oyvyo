const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { distribution, summarizeGroup } = require('./summarize_real_delivery_baseline.cjs');
const script = path.join(__dirname, 'summarize_real_delivery_baseline.cjs');

test('summarizes selected reports from the compact fixture outside the checkout', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-real-summary-'));
  try {
    const result = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);

    const report = JSON.parse(result.stdout);
    assert.equal(report.provider, 'openai');
    assert.deepEqual(report.groups.map(group => group.scenario), [
      'text-page', 'navigation-http', 'navigation-https-pinned',
      'visual-consented-resource-samples', 'visual-no-consent',
    ]);
    assert.equal(report.groups.reduce((total, group) => total + group.attempts, 0), 14);
    assert.equal(report.groups[2].correctVisibleDeliveries, 3);
    assert.ok(report.groups.flatMap(group => group.records).every(record => /^[a-f0-9]{64}$/.test(record.sha256)));
    assert.equal(fs.readdirSync(cwd).length, 0);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

const fixture = (outcome, answer, status = 'passed') => Buffer.from(JSON.stringify({
  status, externalProviderTested: true,
  realProviderCheck: { provider: 'openai', model: 'gpt-5-mini', sourceRequests: 1, sourceTabVisible: true },
  realProviderChat: { outcome, terminalMs: 100, answerPresent: true, fixtureAnswer: answer },
}));
const answer = 'A cúpula do observatório é azul. Fonte: https://127.0.0.1:1234/source';

test('counts only a completed, source-bound navigation with the expected synthetic assertion', () => {
  const cases = { good: fixture('completed', answer), suspended: fixture('suspended', answer),
    missingSource: fixture('completed', 'A cúpula do observatório é azul.'), failedCollector: fixture('completed', answer, 'failed') };
  const reviewed = Object.fromEntries(Object.entries(cases).map(([name, bytes]) => [name, crypto.createHash('sha256').update(bytes).digest('hex')]));
  const result = summarizeGroup({ name: 'navigation-https-pinned', files: Object.keys(cases), reviewed }, file => cases[file]);
  assert.deepEqual(result.outcomes, { completed: 2, suspended: 1, collector_failed: 1 });
  assert.deepEqual(result.observedOutcomes, { completed: 3, suspended: 1 });
  assert.equal(result.correctVisibleDeliveries, 1);
  assert.equal(result.correctVisibleMs.p50Ms, 100);
  assert.equal(summarizeGroup({ name: 'navigation-https-pinned', files: ['good'], reviewed: { good: 'stale' } }, () => cases.good).correctVisibleDeliveries, 0);
});

test('does not infer a correct delivery from a text token or from an empty sample', () => {
  const result = summarizeGroup({ name: 'text-page', files: ['a'] }, () => fixture('completed', answer));
  assert.equal(result.records[0].expectedTokenPresent, true);
  assert.equal(result.correctVisibleDeliveries, 0);
  assert.equal(result.correctVisibleMs, null);
  assert.equal(distribution([]), null);
});

test('retains a timeout observation bound without inventing a delivery or provider proof', () => {
  const timeout = Buffer.from(JSON.stringify({ status: 'failed', error: 'Timed out',
    lastObservedChat: { observedAfterMs: 120146, terminalOutcome: null, terminalMs: null, statusBusy: true } }));
  const result = summarizeGroup({ name: 'visual-timeout', files: ['timeout'] }, () => timeout);
  assert.deepEqual(result.outcomes, { collector_failed: 1 });
  assert.equal(result.records[0].observedOutcome, 'not_terminal_observed');
  assert.equal(result.records[0].elapsedMs, null);
  assert.equal(result.records[0].elapsedKind, null);
  assert.equal(result.records[0].observedAfterMs, 120146);
  assert.equal(result.correctVisibleDeliveries, 0);
  assert.equal(result.correctVisibleMs, null);
});

test('preserves a terminal suspension observed by a failed collector without counting delivery', () => {
  const suspended = Buffer.from(JSON.stringify({ status: 'failed', lastObservedChat: {
    observedAfterMs: 112268, terminalOutcome: 'suspended', terminalMs: 112264 } }));
  const result = summarizeGroup({ name: 'visual', files: ['failed'] }, () => suspended);
  assert.equal(result.records[0].outcome, 'collector_failed');
  assert.equal(result.records[0].observedOutcome, 'suspended');
  assert.deepEqual(result.observedOutcomes, { suspended: 1 });
  assert.equal(result.records[0].elapsedMs, 112264);
  assert.equal(result.records[0].elapsedKind, 'terminal_observation_upper_bound');
  assert.equal(result.correctVisibleDeliveries, 0);
});

test('rejects duplicated input files and invalid durations rather than inflating samples', () => {
  assert.throws(() => summarizeGroup({ name: 'text-page', files: ['a', 'a'] }, () => fixture('completed', answer)), /Duplicate/);
  for (const value of [-1, NaN, Infinity]) assert.throws(() => distribution([value]), /Invalid/);
});

test('does not accept a passing report without verified provider or terminal outcome', () => {
  assert.throws(() => summarizeGroup({ name: 'visual', files: ['bad'] }, () => Buffer.from(JSON.stringify({ status: 'passed' }))));
  assert.throws(() => summarizeGroup({ name: 'visual', files: ['bad'] }, () => Buffer.from(JSON.stringify({ status: 'failed',
    lastObservedChat: { observedAfterMs: 10, terminalOutcome: 'suspended', terminalMs: 20 } }))));
});
