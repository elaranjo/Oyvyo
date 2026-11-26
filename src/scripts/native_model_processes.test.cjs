const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseModelWorkers } = require('./native_model_processes.cjs');
test('recognizes only direct workers or workers under this sidecar supervisor', () => {
  const rows = '10 1 /app/oyvyo-agent\n11 10 /app/oyvyo-agent\n12 11 /runtime/llama-server\n13 10 /runtime/llama-server\n14 1 /app/oyvyo-agent\n15 14 /runtime/llama-server\n16 10 /other/not-guard\n17 16 /runtime/llama-server\n';
  assert.deepEqual(parseModelWorkers(rows, 10).map(row => row.pid), [12, 13]);
  assert.throws(() => parseModelWorkers(rows, 0));
});
