/* Malformed supervisor frames must fail before a worker can be created. */
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const binary = process.env.OYVYO_SIDECAR_PATH;
const frames = [
  '',
  JSON.stringify({ program: [], args: [], env: [] }) + '\n',
  JSON.stringify({ program: [...Buffer.from('/bin/false')], args: [], env: [], extra: true }) + '\n',
  'x'.repeat(128 * 1024 + 1),
];
const results = frames.map(input => {
  const result = spawnSync(binary, ['--model-worker-supervisor-v1'], { input, timeout: 5000, encoding: 'utf8' });
  assert.equal(result.error, undefined); assert.notEqual(result.status, 0); assert.equal(result.signal, null);
  return { rejected: true, exited: true };
});
console.log(JSON.stringify({ cases: results, passed: true, scope: 'Malformed control frames, no model and no browser' }));
