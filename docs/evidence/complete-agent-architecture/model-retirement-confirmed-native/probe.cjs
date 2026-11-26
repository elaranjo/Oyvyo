/* Actual sidecar stop/restart and Qwen worker lifecycle, synthetic public task.
 * No browser, vision, model quality, production package or memory attestation. */
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { RustSidecarClient } = require(path.join(process.env.OYVYO_COMPILED_DIR, 'core/rust_sidecar_client'));
const { EmbeddedModels } = require(path.join(process.env.OYVYO_COMPILED_DIR, 'ai/embedded_models'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-model-owner-profile-'));
const client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
const models = new EmbeddedModels({ getSidecar: () => client });
const workers = parent => execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n').map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(m => m && Number(m[2]) === parent && path.basename(m[3]) === 'llama-server').map(m => Number(m[1]));
const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { if (error.code === 'ESRCH') return false; throw error; } };
const report = { scope: 'Real Qwen load, confirmed worker shutdown and sidecar restart; no browser, vision, model quality, forced crash, installation or memory claim.', platform: process.platform, arch: process.arch };
(async () => {
  try {
    assert.equal((await client.start()).state, 'ready'); const first = client.child; const identity = client.modelLifecycleIdentity; assert.ok(identity && first?.pid);
    models.setChatOpen(true); assert.equal(await models.ensureReady(), true); const oldWorkers = workers(first.pid); assert.equal(oldWorkers.length, 1);
    await client.stop(5000); assert.equal(client.modelLifecycleIdentity, undefined); assert.equal(models.isReady, false); assert.ok(oldWorkers.every(pid => !alive(pid))); assert.equal(client.hasConfirmedModelRetirement(identity), true);
    assert.equal((await client.start()).state, 'ready'); const second = client.child; assert.ok(second?.pid && client.modelLifecycleIdentity && client.modelLifecycleIdentity !== identity);
    assert.equal(await models.ensureReady(), true); assert.equal(models.isReady, true); assert.equal(workers(second.pid).length, 1);
    await models.unload(true); assert.equal(models.isReady, false); assert.deepEqual(workers(second.pid), []);
    report.oldWorkerExitObserved = true; report.newProcessAndLoadAvailable = true; report.oldOwnerRetirementConfirmed = true; report.newWorkerUnloadObserved = true; report.passed = true;
  } catch (error) { report.passed = false; report.error = String(error?.stack ?? error); process.exitCode = 1; }
  finally {
    try { await client.stop(5000); report.sidecarStopped = client.status.state === 'stopped'; } catch (error) { report.cleanupError = String(error); report.passed = false; process.exitCode = 1; }
    fs.rmSync(root, { recursive: true, force: true }); fs.writeFileSync(process.env.OYVYO_OWNER_REPORT, JSON.stringify(report, null, 2) + '\n');
  }
})();
