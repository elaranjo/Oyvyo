/* Read-only process inventory for sidecar-owned local model workers. */
const { execFileSync } = require('node:child_process');
const path = require('node:path');
function parseModelWorkers(output, sidecarPid) {
  if (!Number.isSafeInteger(sidecarPid) || sidecarPid <= 0) throw new Error('Invalid sidecar process identity');
  const rows = output.split('\n').map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(Boolean)
    .map(match => ({ pid: Number(match[1]), parent: Number(match[2]), command: match[3] }));
  const supervisors = new Set(rows.filter(row => row.parent === sidecarPid && path.basename(row.command) === 'oyvyo-agent').map(row => row.pid));
  return rows.filter(row => path.basename(row.command) === 'llama-server' && (row.parent === sidecarPid || supervisors.has(row.parent)));
}
function listModelWorkers(sidecarPid) {
  return parseModelWorkers(execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' }), sidecarPid);
}
module.exports = { parseModelWorkers, listModelWorkers };
