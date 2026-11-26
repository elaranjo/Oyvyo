/* Synthetic host disconnection around actual local Qwen/ShowUI worker loads.
 * No browser, pixels, provider, installed package or memory measurement. */
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const { RustSidecarClient } = require(path.join(process.env.OYVYO_COMPILED_DIR, 'core/rust_sidecar_client'));
const { EmbeddedModels } = require(path.join(process.env.OYVYO_COMPILED_DIR, 'ai/embedded_models'));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-model-release-profile-'));
const client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: root } });
let visible = true;
const models = new EmbeddedModels({ getSidecar: () => visible ? client : undefined });
const workers = parent => execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], { encoding: 'utf8' }).split('\n').map(line => line.trim().match(/^(\d+)\s+(\d+)\s+(.+)$/)).filter(m => m && Number(m[2]) === parent && path.basename(m[3]) === 'llama-server').map(m => Number(m[1]));
const report = { scope: 'Synthetic getter disconnection with real local Qwen and ShowUI loads; no browser, screenshot, semantic quality, packaged app or memory claim.', platform: process.platform, arch: process.arch };
(async () => {
  try {
    assert.equal((await client.start()).state, 'ready'); const child = client.child; assert.ok(child?.pid);
    assert.equal(await models.ensureReady(), true); models.setChatOpen(true); await models.ensureVisionReady();
    const before = workers(child.pid); assert.equal(before.length, 2); report.workersBefore = before.length;
    visible = false;
    for (let i = 0; i < 2; i++) await assert.rejects(models.unload(true), /release is unconfirmed/);
    assert.equal(models.isReady, false); assert.deepEqual(workers(child.pid).sort(), before.sort());
    report.disconnectedAttemptsRejected = 2; report.workersStillPresentWhileDisconnected = true;
    visible = true; await models.unload(true); assert.deepEqual(workers(child.pid), []);
    report.nativeUnloadAcknowledged = true; report.workersAfter = 0; report.passed = true;
  } catch (error) { report.passed = false; report.error = String(error?.stack ?? error); process.exitCode = 1; }
  finally {
    visible = true; try { await models.unload(true); await client.stop(5000); report.sidecarStopped = client.status.state === 'stopped'; } catch (error) { report.cleanupError = String(error); report.passed = false; process.exitCode = 1; }
    fs.rmSync(root, { recursive: true, force: true });
    fs.writeFileSync(process.env.OYVYO_RELEASE_REPORT, JSON.stringify(report, null, 2) + '\n');
  }
})();
