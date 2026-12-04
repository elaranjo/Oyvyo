/* Summarize explicitly selected synthetic runs, retaining their provenance.
 * This is not an aggregate of every development attempt or a real-provider benchmark. */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

const directory = path.resolve('docs/evidence/complete-agent-architecture/boot-external-models-20261128');
const inputs = [
  ['conversation', 'synthetic-chat-delayed.json', 'rendered'],
  ['page-read', 'synthetic-page-read-delayed.json', 'rendered'],
  ['provider-failure', 'synthetic-provider-failure.json', 'rendered'],
  ['form', 'synthetic-form-suspension.json', 'host-action'],
  ['navigation', 'synthetic-navigation-suspension.json', 'host-action'],
  ['visual-effect', 'synthetic-visual-frame-baseline.json', 'runtime-visual'],
];
const summarize = values => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  return { samples: sorted.length, p50: sorted[Math.ceil(sorted.length * .5) - 1],
    p95: sorted[Math.ceil(sorted.length * .95) - 1], min: sorted[0], max: sorted.at(-1),
    standardDeviation: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length) };
};
const report = { schemaVersion: 1, syntheticProvider: true,
  scope: 'Selected fixture runs only; development attempts and other runs are not pooled. Different harnesses and provider delays are not comparable. p95 with three samples is the maximum, not a reliable tail estimate.', cases: [] };
for (const [scenario, filename, kind] of inputs) {
  const bytes = fs.readFileSync(path.join(directory, filename));
  const input = JSON.parse(bytes.toString('utf8'));
  assert.ok(Array.isArray(input.runs) && input.runs.length > 0, filename);
  const outcomes = [], correctDeliveryMs = [];
  for (const run of input.runs) {
    if (kind === 'rendered') {
      const chat = run.syntheticChat;
      assert.ok(chat && typeof chat.outcome === 'string', filename);
      outcomes.push(chat.outcome);
      if (chat.outcome === 'completed' && run.status === 'passed') {
        assert.ok(Number.isFinite(chat.deliveryMs) && chat.deliveryMs >= 0, filename);
        correctDeliveryMs.push(chat.deliveryMs);
      }
    } else if (kind === 'host-action') {
      const result = run.metrics?.scenario;
      assert.ok(result && typeof result.outcome === 'string', filename);
      outcomes.push(result.outcome);
    } else {
      assert.equal(typeof run.report?.runtimeResult?.mode, 'string', filename);
      outcomes.push(run.report.runtimeResult.mode);
    }
  }
  const counts = {};
  for (const outcome of outcomes) counts[outcome] = (counts[outcome] || 0) + 1;
  report.cases.push({ scenario, evidence: filename, evidenceSha256: crypto.createHash('sha256').update(bytes).digest('hex'),
    harness: kind, selectedAttempts: input.runs.length, outcomeCounts: counts,
    correctVisibleDeliveries: correctDeliveryMs.length, correctDeliveryMs: summarize(correctDeliveryMs) });
}
const destination = process.argv[2];
if (destination) fs.writeFileSync(path.resolve(destination), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
else process.stdout.write(JSON.stringify(report, null, 2) + '\n');
