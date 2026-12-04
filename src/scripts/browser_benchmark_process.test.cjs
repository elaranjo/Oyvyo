const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { packagedIdentity, parseWindowsProcessSnapshot, startupCpuMetrics, summarizeResourceWindow, projectResourceTimeline, rendererJsHeapUsedMiB } = require('./browser_benchmark_process.cjs');

test('packaged identity pins executable, app archive, and staged sidecar on each target layout', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-package-identity-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const hash = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
  for (const platform of ['darwin', 'win32', 'linux']) {
    const app = platform === 'darwin' ? path.join(root, 'mac', 'Oyvyo.app') : path.join(root, platform, 'unpacked');
    const executable = platform === 'darwin' ? path.join(app, 'Contents', 'MacOS', 'Oyvyo')
      : path.join(app, platform === 'win32' ? 'Oyvyo.exe' : 'oyvyo');
    const resources = platform === 'darwin' ? path.join(app, 'Contents', 'Resources') : path.join(app, 'resources');
    const sidecar = path.join(resources, 'bin', platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent');
    const entries = [[executable, `executable-${platform}`], [path.join(resources, 'app.asar'), `archive-${platform}`], [sidecar, `sidecar-${platform}`]];
    for (const [file, contents] of entries) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, contents); }
    assert.deepEqual(packagedIdentity(executable, platform), {
      executableSha256: hash(Buffer.from(`executable-${platform}`)),
      asarSha256: hash(Buffer.from(`archive-${platform}`)),
      appAsarSha256: hash(Buffer.from(`archive-${platform}`)),
      sidecarSha256: hash(Buffer.from(`sidecar-${platform}`)),
    });
  }
});

test('Windows resource snapshot collects the browser tree and omits command lines', () => {
  const snapshot = parseWindowsProcessSnapshot(JSON.stringify([
    { ProcessId: 100, ParentProcessId: 1, WorkingSetSize: 104857600, KernelModeTime: 10000000, UserModeTime: 20000000, Name: 'Oyvyo.exe', CommandLine: 'Oyvyo.exe --user-data-dir=private-profile' },
    { ProcessId: 101, ParentProcessId: 100, WorkingSetSize: 209715200, KernelModeTime: 5000000, UserModeTime: 15000000, Name: 'Oyvyo.exe', CommandLine: 'Oyvyo.exe --type=renderer https://private.example' },
    { ProcessId: 102, ParentProcessId: 100, WorkingSetSize: 52428800, KernelModeTime: 1000000, UserModeTime: 4000000, Name: 'oyvyo-agent.exe', CommandLine: 'C:\\private\\oyvyo-agent.exe' },
    { ProcessId: 103, ParentProcessId: 100, WorkingSetSize: 26214400, KernelModeTime: 1000000, UserModeTime: 4000000, Name: 'llama-server.exe', CommandLine: 'C:\\private\\llama-server.exe' },
    { ProcessId: 200, ParentProcessId: 1, WorkingSetSize: 999999999, KernelModeTime: 999999999, UserModeTime: 999999999, Name: 'unrelated.exe', CommandLine: 'unrelated.exe' },
  ]), 100, 42);

  assert.equal(snapshot.sampledAt, 42);
  assert.equal(snapshot.processes.length, 4);
  assert.equal(snapshot.rssMb, 375);
  assert.equal(snapshot.rssMbByProcessType.main, 100);
  assert.equal(snapshot.rssMbByProcessType.renderer, 200);
  assert.equal(snapshot.rssMbByProcessType['native-sidecar'], 50);
  assert.equal(snapshot.rssMbByProcessType['native-model-worker'], 25);
  assert.equal(JSON.stringify(snapshot).includes('private'), false);
  assert.equal(snapshot.processes[1].cpuSeconds, 2);
});

test('startup CPU accounts for child processes that appear after the browser PID', () => {
  const metrics = startupCpuMetrics([
    { sampledAt: 0, processes: [{ pid: 10, type: 'main', cpuSeconds: 0.1 }] },
    { sampledAt: 100, processes: [
      { pid: 10, type: 'main', cpuSeconds: 0.2 },
      { pid: 11, type: 'renderer', cpuSeconds: 0.05 },
    ] },
    { sampledAt: 200, processes: [
      { pid: 10, type: 'main', cpuSeconds: 0.3 },
      { pid: 11, type: 'renderer', cpuSeconds: 0.15 },
    ] },
  ]);

  assert.equal(metrics.cpuCoverage.observedProcessPids, 2);
  assert.equal(metrics.cpuCoverage.measuredProcessPids, 2);
  assert.equal(metrics.cpuPercentByProcessType.main, 100);
  assert.equal(metrics.cpuPercentByProcessType.renderer, 50);
  assert.equal(metrics.cpuPercent, 150);
});

test('startup CPU rejects a single sample or invalid interval', () => {
  assert.throws(() => startupCpuMetrics([{ sampledAt: 0, processes: [] }]), /at least two/);
  assert.throws(() => startupCpuMetrics([
    { sampledAt: 100, processes: [] }, { sampledAt: 100, processes: [] },
  ]), /duration must be positive/);
});

test('resource windows summarize idle RSS and CPU distributions across process-tree intervals', () => {
  const sample = (sampledAt, mainCpu, rendererCpu, rssMb) => ({
    sampledAt,
    processes: [
      { pid: 10, type: 'main', cpuSeconds: mainCpu },
      { pid: 11, parent: 10, type: 'renderer', cpuSeconds: rendererCpu },
    ],
    rssMb,
    rssMbByProcessType: { main: rssMb * 0.4, renderer: rssMb * 0.6 },
  });
  const metrics = summarizeResourceWindow([
    sample(0, 0, 0, 100), sample(1000, 0.2, 0.1, 120), sample(2000, 0.4, 0.2, 110),
  ]);

  assert.equal(metrics.sampleCount, 3);
  assert.equal(metrics.intervalCount, 2);
  assert.equal(metrics.windowSeconds, 2);
  assert.equal(metrics.maximumSampleGapMs, 1000);
  assert.equal(metrics.rssMb.p50, 110);
  assert.equal(metrics.rssMb.p95, 119);
  assert.equal(metrics.cpuPercent.p50, 30);
  assert.equal(metrics.cpuPercent.p95, 30);
  assert.equal(metrics.rssMbByProcessType.renderer.p50, 66);
});

test('resource windows reject missing or non-monotonic samples', () => {
  assert.throws(() => summarizeResourceWindow([{ sampledAt: 0, processes: [], rssMb: 0 }]), /at least two/);
  assert.throws(() => summarizeResourceWindow([
    { sampledAt: 10, processes: [], rssMb: 0 }, { sampledAt: 10, processes: [], rssMb: 0 },
  ]), /interval must be positive/);
});

test('reports the largest observed gap in an irregular resource sample timeline', () => {
  const sample = sampledAt => ({ sampledAt, processes: [], rssMb: 10, rssMbByProcessType: { main: 10 } });
  const metrics = summarizeResourceWindow([sample(100), sample(600), sample(2600)]);
  assert.equal(metrics.windowSeconds, 2.5);
  assert.equal(metrics.maximumSampleGapMs, 2000);
});

test('projects resource samples to a private-data-free timeline with monotonic offsets', () => {
  assert.deepEqual(projectResourceTimeline([
    { sampledAt: 100, rendererJsHeapSampledAt: 105, rendererJsHeapUsedMiB: 2, rssMb: 8, rssMbByProcessType: { main: 5, 'native-sidecar': 2, 'native-model-worker': 0.5, '/private/user/path': 0.5 }, processes: [{ type: 'main' }, { type: 'native-sidecar', pid: 123, command: 'PRIVATE' }] },
    { sampledAt: 1100, rendererJsHeapSampledAt: 1105, rendererJsHeapUsedMiB: 3, rssMb: 9, rssMbByProcessType: { main: 6, 'native-sidecar': 3 }, processes: [{ type: 'main' }, { type: 'native-sidecar' }] },
  ]), [
    { elapsedMs: 0, rssMiB: 8, processCount: 2, rssMiBByProcessType: { main: 5, 'native-sidecar': 2, 'native-model-worker': 0.5, other: 0.5 }, rendererJsHeapUsedMiB: 2, rendererJsHeapElapsedMs: 5, nativeSidecarPresent: true },
    { elapsedMs: 1000, rssMiB: 9, processCount: 2, rssMiBByProcessType: { main: 6, 'native-sidecar': 3 }, rendererJsHeapUsedMiB: 3, rendererJsHeapElapsedMs: 1005, nativeSidecarPresent: true },
  ]);
  assert.throws(() => projectResourceTimeline([
    { sampledAt: 100, rssMb: 8, rssMbByProcessType: {}, processes: [] },
    { sampledAt: 100, rssMb: 8, rssMbByProcessType: {}, processes: [] },
  ]), /invalid/);
});

test('converts only finite CDP renderer heap metrics to MiB', () => {
  assert.equal(rendererJsHeapUsedMiB([{ name: 'JSHeapUsedSize', value: 2 * 1024 * 1024 }]), 2);
  assert.equal(rendererJsHeapUsedMiB([{ name: 'JSHeapTotalSize', value: 99 }]), null);
  assert.equal(rendererJsHeapUsedMiB([{ name: 'JSHeapUsedSize', value: Number.NaN }]), null);
});
