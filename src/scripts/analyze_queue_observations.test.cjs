const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze } = require('./analyze_queue_observations.cjs');

test('separates provably late queue observations from unknown ordering', () => {
  const requests = [
    { requestSequence: 1, durationMs: 100, cancelAckMs: 14, outcome: 'rejected' },
    { requestSequence: 2, durationMs: 200, outcome: 'resolved' },
    { requestSequence: 3, durationMs: 10, outcome: 'rejected' },
  ];
  const result = analyze(requests, [
    { requestSequence: 1, durationMs: 140 },
    { requestSequence: 2, durationMs: 120 },
    { requestSequence: 3, durationMs: 11 },
  ]);
  assert.deepEqual(result.matched.map(row => [row.requestOutcome, row.timing]), [
    ['rejected', 'dequeue_after_settlement'], ['resolved', 'ordering_unknown'], ['rejected', 'ordering_unknown'],
  ]);
  assert.equal(result.matched[0].cancelAckMs, 14);
});

test('excludes invalid cancellation acknowledgment timings from the matched queue evidence', () => {
  const result = analyze([{ requestSequence: 4, durationMs: 20, cancelAckMs: -1, outcome: 'rejected' }],
    [{ requestSequence: 4, durationMs: 2 }]);
  assert.equal(result.matched.length, 0);
  assert.deepEqual(result.excluded, [{ requestSequence: 4, reason: 'invalid_or_ambiguous' }]);
});

test('aggregates distinct inbox and provider-worker waits for one request without losing stage attribution', () => {
  const result = analyze([{ requestSequence: 9, durationMs: 120, outcome: 'resolved' }], [
    { requestSequence: 9, stage: 'inbox', durationMs: 8 },
    { requestSequence: 9, stage: 'provider_worker', durationMs: 31 },
  ]);
  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0].queueMs, 39);
  assert.deepEqual(result.matched[0].queueStages, [
    { stage: 'inbox', durationMs: 8 },
    { stage: 'provider_worker', durationMs: 31 },
  ]);
});

test('treats stage-less legacy queue records as inbox observations', () => {
  const result = analyze([{ requestSequence: 11, durationMs: 40, outcome: 'resolved' }], [
    { requestSequence: 11, durationMs: 7 },
  ]);
  assert.equal(result.matched.length, 1);
  assert.equal(result.matched[0].queueMs, 7);
  assert.deepEqual(result.matched[0].queueStages, [{ stage: 'inbox', durationMs: 7 }]);
});

test('excludes duplicate records for the same queue stage as ambiguous', () => {
  const result = analyze([{ requestSequence: 10, durationMs: 100, outcome: 'resolved' }], [
    { requestSequence: 10, stage: 'provider_worker', durationMs: 2 },
    { requestSequence: 10, stage: 'provider_worker', durationMs: 3 },
  ]);
  assert.equal(result.matched.length, 0);
  assert.deepEqual(result.excluded, [
    { requestSequence: 10, reason: 'invalid_or_ambiguous' },
    { requestSequence: 10, reason: 'invalid_or_ambiguous' },
  ]);
});

test('excludes unknown queue stages rather than silently folding them into a known stage', () => {
  const result = analyze([{ requestSequence: 12, durationMs: 30, outcome: 'resolved' }], [
    { requestSequence: 12, stage: 'unknown', durationMs: 3 },
  ]);
  assert.equal(result.matched.length, 0);
  assert.deepEqual(result.excluded, [{ requestSequence: 12, reason: 'invalid_or_ambiguous' }]);
});

test('excludes duplicate IDs, malformed values and absent requests without exposing contents', () => {
  const result = analyze([
    { requestSequence: 1, durationMs: 10, outcome: 'resolved' },
    { requestSequence: 1, durationMs: 10, outcome: 'resolved' },
    { requestSequence: 2, durationMs: 10, outcome: 'rejected' },
    { requestSequence: 3, durationMs: 10, outcome: 'rejected' },
  ], [
    { requestSequence: 1, durationMs: 5, private: 'SECRET' },
    { requestSequence: 2, durationMs: 1 }, { requestSequence: 2, durationMs: 2 },
    { requestSequence: 3, durationMs: 900001 },
    { requestSequence: 'SECRET', durationMs: 1 }, { requestSequence: 999, durationMs: 1 },
  ]);
  assert.equal(result.matched.length, 0);
  assert.equal(result.excluded.length, 6);
  assert.doesNotMatch(JSON.stringify(result), /SECRET/);
});

test('rejects missing arrays', () => assert.throws(() => analyze([], null), /missing queue metrics/));
