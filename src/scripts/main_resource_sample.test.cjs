const test = require('node:test');
const assert = require('node:assert/strict');
const { selectMainResourceSample, projectMainResourceTimeline } = require('./main_resource_sample.cjs');

const metric = overrides => ({ sampledAtEpochMs: 1000, processRssMiB: 120, heapUsedMiB: 30, externalMiB: 8, arrayBuffersMiB: 2,
  sidecarState: 'ready', pendingRequestCount: 0, pendingTaskRequestCount: 0, activeProviderRequestCount: 0, ...overrides });

test('projects process memory and idle-sidecar counters without raw fields', () => {
  assert.deepEqual(selectMainResourceSample(metric(), 50), {
    observedAtMs: 50, sampledAtEpochMs: 1000, processRssMiB: 120, heapUsedMiB: 30, externalMiB: 8, arrayBuffersMiB: 2,
    sidecarReady: true, pendingRequestCount: 0, pendingTaskRequestCount: 0, activeProviderRequestCount: 0, taskQueueEmpty: true,
  });
});

test('does not call a busy task queue released', () => {
  const selected = selectMainResourceSample(metric({ pendingRequestCount: 2, pendingTaskRequestCount: 1, activeProviderRequestCount: 1 }), 50);
  assert.equal(selected?.sidecarReady, true);
  assert.equal(selected?.taskQueueEmpty, false);
});

test('rejects malformed, non-finite, or page-bearing resource telemetry', () => {
  assert.equal(selectMainResourceSample(metric({ heapUsedMiB: Number.NaN }), 50), null);
  assert.equal(selectMainResourceSample(metric({ pendingTaskRequestCount: 2 }), 50), null);
  assert.equal(selectMainResourceSample(metric({ pageText: 'private content' }), 50), null);
  assert.equal(selectMainResourceSample(metric(), Number.NaN), null);
});

test('projects a monotonic sanitized main-process memory and queue timeline', () => {
  const first = selectMainResourceSample(metric(), 50);
  const second = selectMainResourceSample(metric({ processRssMiB: 121, heapUsedMiB: 31 }), 1050);
  assert.deepEqual(projectMainResourceTimeline([first, second], 50), [
    { elapsedMs: 0, processRssMiB: 120, heapUsedMiB: 30, externalMiB: 8, arrayBuffersMiB: 2,
      pendingRequestCount: 0, pendingTaskRequestCount: 0, activeProviderRequestCount: 0, sidecarReady: true, taskQueueEmpty: true },
    { elapsedMs: 1000, processRssMiB: 121, heapUsedMiB: 31, externalMiB: 8, arrayBuffersMiB: 2,
      pendingRequestCount: 0, pendingTaskRequestCount: 0, activeProviderRequestCount: 0, sidecarReady: true, taskQueueEmpty: true },
  ]);
  assert.equal(projectMainResourceTimeline([second, first], 50), null);
  assert.equal(projectMainResourceTimeline([first], 50), null);
});
