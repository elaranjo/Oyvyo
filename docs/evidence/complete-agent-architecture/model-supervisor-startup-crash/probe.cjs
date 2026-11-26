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
async function waitFor(fn, label, limit = 120000) { const end = Date.now() + limit; while (Date.now() < end) { const value = fn(); if (value) return value; await sleep(10); } throw new Error(`${label} timed out`); }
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
const report = { scope: 'Actual forced termination of a fixture-owned sidecar during Qwen preparation; controlled fallback cleanup. No browser, vision, real user data, memory or package claim.', platform: process.platform, arch: process.arch };
(async () => {
  try {
    assert.equal((await client.start()).state, 'ready'); const first = client.child; oldIdentity = client.modelLifecycleIdentity; assert.ok(first?.pid && oldIdentity);
    const operations = []; const originalRequest = client.request.bind(client);
    client.request = (...args) => { operations.push(args[0]); return originalRequest(...args); };
    let settled = false;
    const initial = client.loadModel('qwen2.5-0.5b').then(() => { settled = true; return 'loaded'; }, () => { settled = true; return 'rejected'; });
    const discovered = await waitFor(() => {
      if (settled) throw new Error('Load settled before worker could be faulted');
      const supervisors = guards(first.pid); if (supervisors.length !== 1) return null;
      const ids = workers(supervisors[0]); return ids.length === 1 ? { supervisor: supervisors[0], worker: ids[0] } : null;
    }, 'worker birth during load');
    assert.equal(settled, false); oldSupervisor = { pid: discovered.supervisor, ...inspect(discovered.supervisor) };
    oldWorker = { pid: discovered.worker, ...inspect(discovered.worker) };
    assert.equal(oldSupervisor.parent, first.pid); assert.equal(oldWorker.parent, oldSupervisor.pid);
    assert.equal(first.kill('SIGKILL'), true); forcedCrash = true; assert.equal(await initial, 'rejected');
    await waitFor(() => client.child && client.child !== first && client.status.state === 'ready', 'automatic sidecar restart');
    report.oldWorkerAliveAtRestart = Boolean(inspect(oldWorker.pid));
    await waitFor(() => !inspect(oldWorker.pid), 'automatic crash cleanup', 15000);
    await waitFor(() => !inspect(oldSupervisor.pid), 'supervisor retirement', 15000);
    assert.equal(client.hasConfirmedModelRetirement(oldIdentity), false);
    assert.equal(operations.filter(op => op === 'model_load').length, 1);
    const second = client.child; assert.equal(guards(second.pid).length, 0);
    await client.loadModel('qwen2.5-0.5b'); const next = guards(second.pid); assert.equal(next.length, 1); assert.equal(workers(next[0]).length, 1);
    await client.unloadModel('qwen2.5-0.5b'); assert.deepEqual(guards(second.pid), []);
    report.firstLoadRejected = true; report.oldWorkerStoppedAutomatically = true; report.oldSupervisorStopped = true;
    report.noAutomaticReplay = true; report.explicitReloadAndReleaseSucceeded = true; report.oldIdentityUnconfirmed = true;
    await cleanupOld(); report.passed = true;
  } catch (error) { report.passed = false; report.error = String(error?.stack ?? error); process.exitCode = 1; }
  finally {
    try { await client.stop(5000); await cleanupOld(); report.sidecarStopped = client.status.state === 'stopped'; } catch (error) { report.cleanupError = String(error); report.passed = false; process.exitCode = 1; }
    fs.rmSync(root, { recursive: true, force: true }); fs.writeFileSync(process.env.OYVYO_CRASH_REPORT, JSON.stringify(report, null, 2) + '\n');
  }
})();
