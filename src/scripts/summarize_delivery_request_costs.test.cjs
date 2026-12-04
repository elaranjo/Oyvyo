const test = require('node:test');
const assert = require('node:assert/strict');
const { summarize } = require('./summarize_delivery_request_costs.cjs');

test('preserves individual planning and provider requests without inventing a sum or task attribution', () => {
  const result = summarize({ platform: 'darwin', arch: 'arm64', realProviderChat: { outcome: 'completed', terminalMs: 1000 }, sidecarRequestMetrics: { cappedAt: 1000, entries: [
    { category: 'provider', purpose: 'intent', provider: 'openai', model: 'gpt-5-mini', endpointClass: 'fixed_remote',
      endpointFingerprint: 'a'.repeat(64), processing: 'remote', requestSequence: 2, durationMs: 700, outcome: 'resolved', body: 'PRIVATE' },
    { category: 'planning', requestSequence: 3, durationMs: 600, outcome: 'resolved' },
    { category: 'provider', requestSequence: 5, durationMs: 2, purpose: 'PRIVATE', outcome: 'resolved' },
    { category: 'other', requestSequence: 4, durationMs: 10 },
  ] } });
  assert.equal(result.terminalObservationUpperBoundMs, 1000);
  assert.deepEqual(result.target, { platform: 'darwin', architecture: 'arm64' });
  assert.deepEqual(result.requests.map(r => [r.category, r.purpose, r.durationMs]), [['provider', 'intent', 700], ['planning', null, 600], ['provider', null, 2]]);
  assert.deepEqual(result.requests[0], { sequence: 2, category: 'provider', purpose: 'intent', provider: 'openai', processing: 'remote',
    endpointClass: 'fixed_remote', endpointFingerprint: 'a'.repeat(64),
    modelFingerprint: require('node:crypto').createHash('sha256').update('gpt-5-mini').digest('hex'), durationMs: 700, outcome: 'resolved' });
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.equal(JSON.stringify(result).includes('gpt-5-mini'), false);
  assert.equal(Object.hasOwn(result, 'totalDurationMs'), false);
});

test('retains suspension and rejects invalid or duplicate metrics', () => {
  assert.equal(summarize({ lastObservedChat: { terminalOutcome: 'suspended' }, sidecarRequestMetrics: { entries: [] } }).outcome, 'suspended');
  assert.throws(() => summarize({ sidecarRequestMetrics: { entries: [{ category: 'provider', requestSequence: 1, durationMs: -1 }] } }), /Invalid request duration/);
  assert.throws(() => summarize({ sidecarRequestMetrics: { entries: [{ category: 'provider', requestSequence: 1, durationMs: 2 }, { category: 'planning', requestSequence: 1, durationMs: 3 }] } }), /Duplicate/);
});

test('keeps confirmed cancellation acknowledgment as a separate bounded duration', () => {
  const result = summarize({ sidecarRequestMetrics: { entries: [
    { category: 'provider', requestSequence: 8, durationMs: 500, cancelAckMs: 14, outcome: 'rejected' },
  ] } });
  assert.deepEqual(result.requests, [{ sequence: 8, category: 'provider', purpose: null, provider: null, processing: null,
    endpointClass: null, modelFingerprint: null, durationMs: 500, cancelAckMs: 14, outcome: 'rejected' }]);
  assert.throws(() => summarize({ sidecarRequestMetrics: { entries: [
    { category: 'provider', requestSequence: 8, durationMs: 500, cancelAckMs: -1, outcome: 'rejected' },
  ] } }), /Invalid cancellation acknowledgment duration/);
});

test('retains closed visual provider stages and redacts unknown purposes', () => {
  const result = summarize({ sidecarRequestMetrics: { entries: [
    { category: 'provider', purpose: 'task_visual_assessment', requestSequence: 11, durationMs: 8000, outcome: 'resolved' },
    { category: 'provider', purpose: 'task_visual_reading', requestSequence: 12, durationMs: 3000, outcome: 'resolved' },
    { category: 'provider', purpose: 'task_visual_review', requestSequence: 13, durationMs: 4000, outcome: 'resolved' },
    { category: 'provider', purpose: 'PRIVATE_STAGE', provider: 'PRIVATE_PROVIDER', model: 'PRIVATE_MODEL', endpointClass: 'PRIVATE_ENDPOINT',
      endpointFingerprint: 'PRIVATE_HASH', processing: 'PRIVATE_PROCESSING', requestSequence: 14, durationMs: 1, outcome: 'provider_failed' },
  ] } });
  assert.deepEqual(result.requests.map(request => request.purpose), [
    'task_visual_assessment', 'task_visual_reading', 'task_visual_review', null,
  ]);
  assert.deepEqual(result.requests[3], { sequence: 14, category: 'provider', purpose: null, provider: null, processing: null,
    endpointClass: null, modelFingerprint: require('node:crypto').createHash('sha256').update('PRIVATE_MODEL').digest('hex'),
    durationMs: 1, outcome: 'provider_failed' });
  assert.equal(JSON.stringify(result).match(/PRIVATE/g), null);
});
