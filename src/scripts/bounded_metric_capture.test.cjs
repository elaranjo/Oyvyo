const test = require('node:test');
const assert = require('node:assert/strict');
const { createBoundedMetricCapture, captureMetricLogLine, createMetricLogLineCollector } = require('./bounded_metric_capture.cjs');

test('keeps per-array capacity and counts every dropped metric without storing overflow', () => {
  const capture = createBoundedMetricCapture(2);
  for (const kind of ['entries', 'transport', 'queue', 'screenshots', 'visualProbes', 'visualAssessmentPhases']) {
    assert.equal(capture.append(kind, { index: 1 }), true);
    assert.equal(capture.append(kind, { index: 2 }), true);
    assert.equal(capture.append(kind, { index: 3 }), false);
    assert.equal(capture.append(kind, { index: 4 }), false);
  }
  assert.deepEqual(capture.snapshot(), {
    capacities: { entries: 2, transport: 2, queue: 2, screenshots: 2, visualProbes: 2, visualAssessmentPhases: 2 },
    dropped: { entries: 2, transport: 2, queue: 2, screenshots: 2, visualProbes: 2, visualAssessmentPhases: 2 },
    invalid: { entries: 0, transport: 0, queue: 0, screenshots: 0, visualProbes: 0, visualAssessmentPhases: 0 },
  });
  assert.deepEqual(capture.values.transport, [{ index: 1 }, { index: 2 }]);
});

test('tracks malformed records independently from capacity overflow', () => {
  const capture = createBoundedMetricCapture(2);
  capture.recordInvalid('transport');
  capture.append('transport', { requestSequence: 1 });
  capture.append('transport', { requestSequence: 2 });
  capture.append('transport', { requestSequence: 3 });
  assert.deepEqual(capture.snapshot().dropped, { entries: 0, transport: 1, queue: 0, screenshots: 0, visualProbes: 0, visualAssessmentPhases: 0 });
  assert.deepEqual(capture.snapshot().invalid, { entries: 0, transport: 1, queue: 0, screenshots: 0, visualProbes: 0, visualAssessmentPhases: 0 });
});

test('rejects invalid capacities and unknown metric arrays', () => {
  assert.throws(() => createBoundedMetricCapture(0), /metric_capacity_invalid/);
  assert.throws(() => createBoundedMetricCapture(100_001), /metric_capacity_invalid/);
  assert.throws(() => createBoundedMetricCapture().append('privatePayload', {}), /metric_kind_invalid/);
});

test('recognizes valid metric records and malformed or truncated records by marker', () => {
  const capture = createBoundedMetricCapture(4);
  const selected = value => value.accept === true ? { requestSequence: value.requestSequence } : null;
  for (const [line, expectedKind] of [
    ['[OyvyoIpcMetric] {"requestSequence":1}', 'entries'],
    ['[OyvyoProviderTransportMetric] {"requestSequence":2}', 'transport'],
    ['[OyvyoQueueMetric] {"requestSequence":3}', 'queue'],
    ['[OyvyoScreenshotMetric] {"requestSequence":4}', 'screenshots'],
    ['[OyvyoVisualProbeMetric] {"requestSequence":5,"accept":true}', 'visualProbes'],
    ['[OyvyoVisualAssessmentPhaseMetric] {"requestSequence":6,"phase":"provider_dispatch","outcome":"started"}', 'visualAssessmentPhases'],
  ]) {
    assert.deepEqual(captureMetricLogLine(line, capture, { observedAtMs: 10, selectVisualProbe: selected }),
      { recognized: true, kind: expectedKind, valid: true, ...(expectedKind === 'visualProbes' ? { stored: true } : {}) });
  }
  assert.deepEqual(captureMetricLogLine('[OyvyoIpcMetric] {"requestSequence":', capture, { observedAtMs: 11 }),
    { recognized: true, kind: 'entries', valid: false });
  assert.deepEqual(captureMetricLogLine('[OyvyoQueueMetric] malformed-without-json', capture),
    { recognized: true, kind: 'queue', valid: false });
  assert.deepEqual(capture.snapshot().invalid, { entries: 1, transport: 0, queue: 1, screenshots: 0, visualProbes: 0, visualAssessmentPhases: 0 });
  assert.equal(captureMetricLogLine('ordinary diagnostic', capture).recognized, false);
});

test('accounts for oversized metric lines without retaining them and resumes at the next line', () => {
  const capture = createBoundedMetricCapture(4);
  const collector = createMetricLogLineCollector(64);
  collector.consume('[OyvyoProviderTransportMetric] {"payload":"' + 'x'.repeat(40), capture);
  collector.consume('y'.repeat(40), capture);
  collector.consume('"}\n[OyvyoProviderTransportMetric] {"requestSequence":7}\n', capture);
  assert.deepEqual(capture.values.transport, [{ requestSequence: 7 }]);
  assert.equal(capture.snapshot().invalid.transport, 1);
  assert.equal(capture.snapshot().dropped.transport, 0);
});

test('counts a complete oversized metric line once', () => {
  const capture = createBoundedMetricCapture(4);
  const collector = createMetricLogLineCollector(32);
  collector.consume('[OyvyoQueueMetric] ' + 'x'.repeat(40) + '\n', capture);
  assert.equal(capture.snapshot().invalid.queue, 1);
  assert.deepEqual(capture.values.queue, []);
});
