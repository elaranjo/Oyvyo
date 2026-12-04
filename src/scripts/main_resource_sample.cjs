const ALLOWED_FIELDS = [
  'sampledAtEpochMs', 'processRssMiB', 'heapUsedMiB', 'externalMiB', 'arrayBuffersMiB',
  'sidecarState', 'pendingRequestCount', 'pendingTaskRequestCount', 'activeProviderRequestCount',
];
const SIDECAR_STATES = new Set(['stopped', 'starting', 'warming', 'ready', 'error', 'stopping']);

function selectMainResourceSample(value, observedAtMs) {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== ALLOWED_FIELDS.length || Object.keys(value).some(key => !ALLOWED_FIELDS.includes(key)) ||
      !Number.isFinite(observedAtMs) || observedAtMs < 0 ||
      !Number.isFinite(value.sampledAtEpochMs) || value.sampledAtEpochMs < 0 ||
      !['processRssMiB', 'heapUsedMiB', 'externalMiB', 'arrayBuffersMiB'].every(key => Number.isFinite(value[key]) && value[key] >= 0) ||
      !SIDECAR_STATES.has(value.sidecarState) ||
      !['pendingRequestCount', 'pendingTaskRequestCount', 'activeProviderRequestCount'].every(key => Number.isSafeInteger(value[key]) && value[key] >= 0) ||
      value.pendingTaskRequestCount > value.pendingRequestCount) return null;
  return {
    observedAtMs,
    sampledAtEpochMs: value.sampledAtEpochMs,
    processRssMiB: value.processRssMiB,
    heapUsedMiB: value.heapUsedMiB,
    externalMiB: value.externalMiB,
    arrayBuffersMiB: value.arrayBuffersMiB,
    sidecarReady: value.sidecarState === 'ready',
    pendingRequestCount: value.pendingRequestCount,
    pendingTaskRequestCount: value.pendingTaskRequestCount,
    activeProviderRequestCount: value.activeProviderRequestCount,
    taskQueueEmpty: value.pendingTaskRequestCount === 0 && value.activeProviderRequestCount === 0,
  };
}

function projectMainResourceTimeline(samples, startedAtMs) {
  if (!Array.isArray(samples) || samples.length < 2 || !Number.isFinite(startedAtMs) || startedAtMs < 0) return null;
  const timeline = [];
  let previousElapsedMs = -1;
  for (const sample of samples) {
    if (!sample || !Number.isFinite(sample.observedAtMs) || sample.observedAtMs < startedAtMs ||
        !['processRssMiB', 'heapUsedMiB', 'externalMiB', 'arrayBuffersMiB'].every(key => Number.isFinite(sample[key]) && sample[key] >= 0) ||
        !['pendingRequestCount', 'pendingTaskRequestCount', 'activeProviderRequestCount'].every(key => Number.isSafeInteger(sample[key]) && sample[key] >= 0) ||
        typeof sample.sidecarReady !== 'boolean' || typeof sample.taskQueueEmpty !== 'boolean') return null;
    const elapsedMs = Math.round(sample.observedAtMs - startedAtMs);
    if (elapsedMs < previousElapsedMs) return null;
    previousElapsedMs = elapsedMs;
    timeline.push({ elapsedMs, processRssMiB: sample.processRssMiB, heapUsedMiB: sample.heapUsedMiB,
      externalMiB: sample.externalMiB, arrayBuffersMiB: sample.arrayBuffersMiB,
      pendingRequestCount: sample.pendingRequestCount, pendingTaskRequestCount: sample.pendingTaskRequestCount,
      activeProviderRequestCount: sample.activeProviderRequestCount, sidecarReady: sample.sidecarReady,
      taskQueueEmpty: sample.taskQueueEmpty });
  }
  return timeline;
}

module.exports = { selectMainResourceSample, projectMainResourceTimeline };
