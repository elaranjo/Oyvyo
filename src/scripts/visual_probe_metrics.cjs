'use strict';
function selectVisualProbeMetric(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Number.isInteger(value.index) || value.index < 0 || value.index > 2 ||
      !['matched', 'invalid_format', 'invalid_shape', 'nonce_mismatch', 'visual_mismatch'].includes(value.outcome)) return undefined;
  return { index: value.index, outcome: value.outcome };
}
module.exports = { selectVisualProbeMetric };
