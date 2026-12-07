/* Summarize named, comparable synthetic-page experiments using a real model.
 * This intentionally does not pool excluded/older development runs. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const fixturePath = path.join(__dirname, 'fixtures', 'real-delivery-baseline.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
assert.equal(fixture.schemaVersion, 1);
assert.equal(fixture.provider, 'openai');
assert.equal(fixture.model, 'gpt-5-mini');
const groups = [
  { name: 'text-page', files: ['real-openai-page-sufficiency.json', 'real-openai-page-sufficiency-2.json', 'real-openai-page-sufficiency-3.json'] },
  { name: 'navigation-http', files: [1, 2, 3].map(n => `real-openai-navigation-${n}.json`) },
  { name: 'navigation-https-pinned', files: [2, 3, 4].map(n => `real-openai-navigation-https-${n}.json`), reviewed: {
    'real-openai-navigation-https-2.json': '0bf3ef3adf681aa9dec03a0450388936ca101c32e3c60306403c92127d3c6ebe',
    'real-openai-navigation-https-3.json': 'ed1f282db4c4b2cee2db6c2564759ec7371c5b45a34099ec51a101da7318b920',
    'real-openai-navigation-https-4.json': '4d505bf35c7e791351e71d1b8ed2f41edc1c9bf8dc4212acc276094c8b400433',
  } },
  { name: 'visual-consented-resource-samples', files: [1, 2].map(n => `real-openai-visual-resources-${n}.json`) },
  { name: 'visual-no-consent', files: [1, 2, 3].map(n => `real-openai-visual-no-consent-after-${n}.json`) },
];
function distribution(values) {
  if (!values.length) return null;
  assert.ok(values.every(value => Number.isFinite(value) && value >= 0), 'Invalid delivery duration');
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return { samples: sorted.length, p50Ms: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1], minMs: sorted[0], maxMs: sorted.at(-1),
    standardDeviationMs: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length) };
}
function observedTerminal(report) {
  const outcomes = ['completed', 'failed', 'suspended', 'cancelled', 'awaiting_clarification', 'delivery_pending'];
  const chat = report.realProviderChat;
  if (chat) {
    assert.ok(outcomes.includes(chat.outcome) && Number.isFinite(chat.terminalMs) && chat.terminalMs >= 0, 'Invalid terminal observation');
    return { observedOutcome: chat.outcome, terminalMs: chat.terminalMs, observedAfterMs: null };
  }
  const last = report.lastObservedChat;
  if (!last) return { observedOutcome: 'not_observed', terminalMs: null, observedAfterMs: null };
  assert.ok(Number.isFinite(last.observedAfterMs) && last.observedAfterMs >= 0, 'Invalid observation bound');
  if (last.terminalOutcome != null) {
    assert.ok(outcomes.includes(last.terminalOutcome) && Number.isFinite(last.terminalMs) && last.terminalMs >= 0 && last.terminalMs <= last.observedAfterMs, 'Invalid last terminal observation');
    return { observedOutcome: last.terminalOutcome, terminalMs: last.terminalMs, observedAfterMs: last.observedAfterMs };
  }
  return { observedOutcome: 'not_terminal_observed', terminalMs: null, observedAfterMs: last.observedAfterMs };
}
function summarizeGroup(group, readFile = file => Buffer.from(JSON.stringify(fixture.reports[file]))) {
  assert.equal(new Set(group.files).size, group.files.length, 'Duplicate evidence file in scenario');
  const counts = {}, observedOutcomes = {}, correctVisibleMs = [], records = [];
  for (const file of group.files) {
    const bytes = readFile(file), report = JSON.parse(bytes.toString('utf8'));
    const sha256 = report.sourceSha256 ?? crypto.createHash('sha256').update(bytes).digest('hex');
    const chat = report.realProviderChat;
    const observation = observedTerminal(report);
    if (report.status === 'passed') {
      assert.equal(report.externalProviderTested, true, file);
      assert.equal(report.realProviderCheck?.provider, 'openai', file);
      assert.equal(report.realProviderCheck?.model, 'gpt-5-mini', file);
      assert.ok(chat, `Passing collector lacks terminal observation: ${file}`);
    }
    const outcome = report.status === 'passed' ? observation.observedOutcome : 'collector_failed';
    counts[outcome] = (counts[outcome] || 0) + 1;
    observedOutcomes[observation.observedOutcome] = (observedOutcomes[observation.observedOutcome] || 0) + 1;
    // These three stored synthetic answers were also reviewed: the exact
    // assertion and source citation must appear in the assistant message.
    const checkedNavigation = group.name === 'navigation-https-pinned' && group.reviewed?.[file] === sha256 && outcome === 'completed' &&
      report.realProviderCheck.sourceRequests > 0 && report.realProviderCheck.sourceTabVisible === true &&
      /a cúpula do observatório é azul\./i.test(chat.fixtureAnswer ?? '') &&
      /https:\/\/127\.0\.0\.1:\d+\/source/.test(chat.fixtureAnswer ?? '');
    if (checkedNavigation) correctVisibleMs.push(chat.terminalMs);
    records.push({ evidence: file, sha256, outcome, observedOutcome: observation.observedOutcome,
      elapsedMs: observation.terminalMs, elapsedKind: observation.terminalMs === null ? null : 'terminal_observation_upper_bound',
      observedAfterMs: observation.observedAfterMs, expectedTokenPresent: chat?.answerPresent === true, checkedNavigation,
      screenshotCount: report.sidecarRequestMetrics?.screenshots?.length ?? null });
  }
  return { scenario: group.name, attempts: records.length, outcomes: counts, observedOutcomes,
    correctVisibleDeliveries: correctVisibleMs.length, correctVisibleMs: distribution(correctVisibleMs), records };
}
function buildReport() {
  return { schemaVersion: 1, provider: 'openai', model: 'gpt-5-mini', syntheticPages: true,
    scope: 'Named runs only; scenarios, candidates and policies are separate. Token matches alone are not counted as correct deliveries. HTTPS uses an isolated pinned test certificate. Three samples cannot establish tail performance.',
    groups: groups.map(group => summarizeGroup(group)) };
}
if (require.main === module) {
  const output = `${JSON.stringify(buildReport(), null, 2)}\n`;
  if (process.argv[2]) fs.writeFileSync(path.resolve(process.argv[2]), output, { flag: 'wx' });
  else process.stdout.write(output);
}
module.exports = { distribution, summarizeGroup, observedTerminal };
