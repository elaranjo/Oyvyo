/* A cleanly reaped early worker exit must retire its supervisor without
 * treating successful cleanup as a supervisor failure. Synthetic only. */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const program = process.env.OYVYO_SIDECAR_PATH, output = process.env.OYVYO_EXIT_REPORT;
const child = spawn(program, ['--model-worker-supervisor-v1'], { stdio: ['pipe', 'ignore', 'pipe'] });
let diagnostic = ''; child.stderr.on('data', data => { diagnostic += data.toString(); });
child.stdin.write(JSON.stringify({ program: [...Buffer.from('/usr/bin/true')], args: [], env: [] }) + '\n');
let timedOut = false;
const timer = setTimeout(() => { timedOut = true; child.stdin.end(); }, 3000);
child.on('exit', (code, signal) => {
  clearTimeout(timer); child.stdin.end();
  const result = { passed: code === 0 && signal === null && !timedOut, code, signal, timedOut, scope: 'Synthetic early worker exit; no browser or model.' };
  fs.writeFileSync(output, JSON.stringify(result, null, 2) + '\n');
  if (!result.passed) { console.error(diagnostic); process.exitCode = 1; }
});
