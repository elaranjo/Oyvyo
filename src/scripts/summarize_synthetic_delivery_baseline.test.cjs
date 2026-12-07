const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const script = path.join(__dirname, 'summarize_synthetic_delivery_baseline.cjs');

test('summarizes the reviewed fixture without depending on checkout evidence paths', () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-synthetic-summary-'));
  try {
    const result = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr);

    const report = JSON.parse(result.stdout);
    assert.equal(report.syntheticProvider, true);
    assert.deepEqual(report.cases.map(item => item.scenario), [
      'conversation', 'page-read', 'provider-failure', 'form', 'navigation', 'visual-effect',
    ]);
    assert.equal(report.cases.reduce((total, item) => total + item.selectedAttempts, 0), 18);
    assert.equal(report.cases[0].correctVisibleDeliveries, 3);
    assert.equal(report.cases[0].correctDeliveryMs.p50, 822.9000000953674);
    assert.deepEqual(report.cases[2].outcomeCounts, { failed: 3 });
    assert.deepEqual(report.cases[3].outcomeCounts, { suspended: 3 });
    assert.deepEqual(report.cases[5].outcomeCounts, { suspended: 3 });
    assert.ok(report.cases.every(item => /^[a-f0-9]{64}$/.test(item.evidenceSha256)));
    assert.equal(fs.readdirSync(cwd).length, 0);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});
