/* Forced termination of this probe's own isolated sidecar and recorded worker.
 * No browser, personal data, vision model, memory or packaged release claim. */
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { RustSidecarClient } = require(path.join(process.env.OYVYO_COMPILED_DIR, 'core/rust_sidecar_client'));
const { EmbeddedModels } = require(path.join(process.env.OYVYO_COMPILED_DIR, 'ai/embedded_models'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-model-crash-profile-'));
const client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
const models = new EmbeddedModels({ getSidecar: () => client });
const guards = parent => execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n').map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(m => m && Number(m[2]) === parent && path.basename(m[3]) === 'oyvyo-agent').map(m => Number(m[1]));
const workers = parent => execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n').map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(m => m && Number(m[2]) === parent && path.basename(m[3]) === 'llama-server').map(m => Number(m[1]));
const inspect = pid => { try { const read = field => execFileSync('ps', ['-p', String(pid), '-o', `${field}=`], { encoding: 'utf8' }).trim(); const state = read('stat'); if (!state || state.startsWith('Z')) return null; return { parent: Number(read('ppid')), birth: read('lstart'), command: read('comm') }; } catch (error) { if (error.status === 1) return null; throw error; } };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(fn, label, limit = 120000) { const end = Date.now() + limit; while (Date.now() < end) { const value = fn(); if (value) return value; await sleep(100); } throw new Error(`${label} timed out`); }
let oldWorker, oldSupervisor, oldIdentity, forcedCrash = false;
async function cleanupOld() {
  if (!oldWorker) return;
  let current = inspect(oldWorker.pid); if (!current) return;
  const sameOwnedOrphan = value => { const guard = oldSupervisor && inspect(oldSupervisor.pid); const sameGuard = guard && guard.parent === 1 && guard.birth === oldSupervisor.birth && guard.command === oldSupervisor.command && path.basename(guard.command) === 'oyvyo-agent'; return value && (value.parent === 1 || (sameGuard && value.parent === oldSupervisor.pid)) && value.birth === oldWorker.birth && value.command === oldWorker.command && path.basename(value.command) === 'llama-server'; };
  if (!forcedCrash || !sameOwnedOrphan(current)) throw new Error('Cannot safely identify original orphan; refusing to signal');
  process.kill(oldWorker.pid, 'SIGTERM');
  const end = Date.now() + 3000; while (Date.now() < end && inspect(oldWorker.pid)) await sleep(100);
  current = inspect(oldWorker.pid); if (current) { if (!sameOwnedOrphan(current)) throw new Error('Orphan identity changed; refusing to signal'); process.kill(oldWorker.pid, 'SIGKILL'); await waitFor(() => !inspect(oldWorker.pid), 'fixture orphan termination', 3000); }
}
const report = { scope: 'Actual forced termination of a fixture-owned sidecar; isolated Qwen with child supervisor and controlled fallback cleanup. No browser, vision, real user data, memory or package claim.', platform: process.platform, arch: process.arch };
(async () => {
  try {
    assert.equal((await client.start()).state, 'ready'); const first = client.child; oldIdentity = client.modelLifecycleIdentity; assert.ok(first?.pid && oldIdentity);
    models.setChatOpen(true); assert.equal(await models.ensureReady(), true); const supervisors = guards(first.pid); assert.equal(supervisors.length, 1); oldSupervisor = { pid: supervisors[0], ...inspect(supervisors[0]) }; assert.equal(oldSupervisor.parent, first.pid); const ids = workers(supervisors[0]); assert.equal(ids.length, 1); assert.deepEqual(require(path.resolve('src/scripts/native_model_processes.cjs')).listModelWorkers(first.pid).map(worker => worker.pid), ids);
    const details = inspect(ids[0]); assert.equal(details.parent, supervisors[0]); oldWorker = { pid: ids[0], ...details };
    assert.equal(first.kill('SIGKILL'), true); forcedCrash = true;
    await waitFor(() => client.child && client.child !== first && client.status.state === 'ready', 'automatic sidecar restart');
    assert.notEqual(client.modelLifecycleIdentity, oldIdentity); assert.equal(client.hasConfirmedModelRetirement(oldIdentity), false);
    await waitFor(() => !inspect(oldWorker.pid), 'automatic crash cleanup', 15000); await waitFor(() => !inspect(oldSupervisor.pid), 'supervisor retirement', 15000); report.originalWorkerSurvivedCrash = false; report.originalSupervisorStopped = true;
    assert.equal(await models.ensureReady(), true); const replacement = client.child; const nextSupervisors = guards(replacement.pid); assert.equal(nextSupervisors.length, 1); assert.equal(workers(nextSupervisors[0]).length, 1);
    await assert.rejects(models.unload(true), /release is unconfirmed/); assert.deepEqual(guards(replacement.pid), []);
    report.newWorkerReleased = true; report.oldOwnerRemainsUnconfirmed = true;
    await cleanupOld(); report.originalWorkerStoppedAutomatically = !inspect(oldWorker.pid); report.passed = true;
  } catch (error) { report.passed = false; report.error = String(error?.stack ?? error); process.exitCode = 1; }
  finally {
    try { await client.stop(5000); await cleanupOld(); report.sidecarStopped = client.status.state === 'stopped'; } catch (error) { report.cleanupError = String(error); report.passed = false; process.exitCode = 1; }
    fs.rmSync(root, { recursive: true, force: true }); fs.writeFileSync(process.env.OYVYO_CRASH_REPORT, JSON.stringify(report, null, 2) + '\n');
  }
})();
