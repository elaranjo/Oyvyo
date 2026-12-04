'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { selectVisualProbeMetric } = require('./visual_probe_metrics.cjs');
test('preserves only closed synthetic probe category and bounded index', () => {
  assert.deepEqual(selectVisualProbeMetric({ index: 2, outcome: 'visual_mismatch', response: 'PRIVATE', nonce: 'PRIVATE' }),
    { index: 2, outcome: 'visual_mismatch' });
  for (const value of [null, [], { index: 3, outcome: 'matched' }, { index: 1, outcome: 'PRIVATE' }, { index: 0.5, outcome: 'matched' }]) {
    assert.equal(selectVisualProbeMetric(value), undefined);
  }
});
