const METRIC_KINDS = Object.freeze(['entries', 'transport', 'queue', 'screenshots', 'visualProbes', 'visualAssessmentPhases']);
const LOG_MARKERS = Object.freeze({
  '[OyvyoIpcMetric]': 'entries',
  '[OyvyoProviderTransportMetric]': 'transport',
  '[OyvyoQueueMetric]': 'queue',
  '[OyvyoScreenshotMetric]': 'screenshots',
  '[OyvyoVisualProbeMetric]': 'visualProbes',
  '[OyvyoVisualAssessmentPhaseMetric]': 'visualAssessmentPhases',
});

function createBoundedMetricCapture(capacity = 1000) {
  if (!Number.isSafeInteger(capacity) || capacity < 1 || capacity > 100_000) {
    throw new Error('metric_capacity_invalid');
  }
  const values = Object.fromEntries(METRIC_KINDS.map(kind => [kind, []]));
  const dropped = Object.fromEntries(METRIC_KINDS.map(kind => [kind, 0]));
  const invalid = Object.fromEntries(METRIC_KINDS.map(kind => [kind, 0]));
  const capacities = Object.fromEntries(METRIC_KINDS.map(kind => [kind, capacity]));

  function append(kind, value) {
    if (!METRIC_KINDS.includes(kind)) throw new Error('metric_kind_invalid');
    if (values[kind].length >= capacity) {
      dropped[kind]++;
      return false;
    }
    values[kind].push(value);
    return true;
  }

  function recordInvalid(kind) {
    if (!METRIC_KINDS.includes(kind)) throw new Error('metric_kind_invalid');
    invalid[kind]++;
  }

  function snapshot() {
    return { capacities: { ...capacities }, dropped: { ...dropped }, invalid: { ...invalid } };
  }

  return { values, append, recordInvalid, snapshot };
}

function captureMetricLogLine(line, capture, { observedAtMs, selectVisualProbe } = {}) {
  if (typeof line !== 'string') return { recognized: false };
  const marker = Object.keys(LOG_MARKERS).find(value => line.startsWith(value));
  if (!marker) return { recognized: false };
  const kind = LOG_MARKERS[marker];
  const payload = line.slice(marker.length).trimStart();
  try {
    const value = JSON.parse(payload);
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error('metric_record_invalid');
    if (kind === 'entries') {
      if (!Number.isFinite(observedAtMs) || observedAtMs < 0) throw new Error('metric_timestamp_invalid');
      capture.append(kind, { ...value, observedAtMs });
      return { recognized: true, kind, valid: true };
    }
    if (kind === 'visualProbes') {
      if (typeof selectVisualProbe !== 'function') throw new Error('visual_probe_selector_missing');
      const selected = selectVisualProbe(value);
      if (selected !== null && selected !== undefined) capture.append(kind, selected);
      return { recognized: true, kind, valid: true, stored: selected !== null && selected !== undefined };
    }
    if (kind === 'visualAssessmentPhases') {
      if ((!Number.isSafeInteger(value.requestSequence) && value.requestSequence !== undefined) ||
          !['authorization', 'witness_prepare', 'capability_verify', 'provider_dispatch', 'provider_validation',
            'image_context_validation', 'provider_client_init', 'provider_payload_build', 'provider_request_build',
            'http_transport', 'http_send'].includes(value.phase) ||
          !['started', 'ok', 'failed'].includes(value.outcome)) throw new Error('visual_assessment_phase_invalid');
    }
    capture.append(kind, value);
    return { recognized: true, kind, valid: true };
  } catch {
    capture.recordInvalid(kind);
    return { recognized: true, kind, valid: false };
  }
}

function createMetricLogLineCollector(maxLineLength = 4096) {
  if (!Number.isSafeInteger(maxLineLength) || maxLineLength < 1 || maxLineLength > 1_000_000) {
    throw new Error('metric_line_limit_invalid');
  }
  let pending = '';
  let discarding = false;

  function consume(chunk, capture, options) {
    if (typeof chunk !== 'string') throw new Error('metric_log_chunk_invalid');
    let input = chunk;
    let truncatedLines = 0;
    if (discarding) {
      const newline = input.indexOf('\n');
      if (newline < 0) return { truncatedLines };
      input = input.slice(newline + 1);
      truncatedLines++;
      discarding = false;
    }
    const lines = (pending + input).split('\n');
    pending = lines.pop();
    for (const line of lines) {
      if (line.length > maxLineLength) {
        const marker = Object.keys(LOG_MARKERS).find(value => line.startsWith(value));
        if (marker) capture.recordInvalid(LOG_MARKERS[marker]);
        truncatedLines++;
        continue;
      }
      captureMetricLogLine(line, capture, options);
    }
    if (!discarding && pending.length > maxLineLength) {
      const marker = Object.keys(LOG_MARKERS).find(value => pending.startsWith(value));
      if (marker) capture.recordInvalid(LOG_MARKERS[marker]);
      pending = '';
      discarding = true;
    }
    return { truncatedLines };
  }

  return { consume };
}

module.exports = { METRIC_KINDS, createBoundedMetricCapture, captureMetricLogLine, createMetricLogLineCollector };
