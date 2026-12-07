/*
 * Rebuild the selected synthetic delivery summary from its reviewed compact
 * fixture. Raw packaged-run artifacts stay outside this consumer's inputs.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const fixturePath = path.join(__dirname, 'fixtures', 'synthetic-delivery-baseline.json');

function summarize(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mean = sorted.reduce((total, value) => total + value, 0) / sorted.length;
  return {
    samples: sorted.length,
    p50: sorted[Math.ceil(sorted.length * 0.5) - 1],
    p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
    min: sorted[0],
    max: sorted.at(-1),
    standardDeviation: Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length),
  };
}

function createReport(fixture) {
  assert.equal(fixture.schemaVersion, 1);
  assert.equal(fixture.syntheticProvider, true);
  assert.ok(Array.isArray(fixture.cases) && fixture.cases.length > 0);

  const cases = fixture.cases.map(item => {
    assert.ok(Array.isArray(item.runs) && item.runs.length > 0, item.evidence);
    const outcomes = [];
    const correctDeliveryMs = [];

    for (const run of item.runs) {
      assert.equal(typeof run.outcome, 'string', item.evidence);
      outcomes.push(run.outcome);
      if (run.outcome === 'completed' && run.status === 'passed') {
        assert.ok(Number.isFinite(run.correctDeliveryMs) && run.correctDeliveryMs >= 0, item.evidence);
        correctDeliveryMs.push(run.correctDeliveryMs);
      }
    }

    const outcomeCounts = {};
    for (const outcome of outcomes) outcomeCounts[outcome] = (outcomeCounts[outcome] || 0) + 1;
    return {
      scenario: item.scenario,
      evidence: item.evidence,
      evidenceSha256: item.evidenceSha256,
      harness: item.harness,
      selectedAttempts: item.runs.length,
      outcomeCounts,
      correctVisibleDeliveries: correctDeliveryMs.length,
      correctDeliveryMs: summarize(correctDeliveryMs),
    };
  });

  return {
    schemaVersion: 1,
    syntheticProvider: true,
    scope: fixture.scope,
    cases,
  };
}

function main() {
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
  const report = createReport(fixture);
  const destination = process.argv[2];
  const output = JSON.stringify(report, null, 2) + '\n';
  if (destination) fs.writeFileSync(path.resolve(destination), output, { flag: 'wx' });
  else process.stdout.write(output);
}

if (require.main === module) main();

module.exports = { createReport };
