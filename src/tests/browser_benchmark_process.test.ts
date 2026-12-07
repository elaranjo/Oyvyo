import { describe, it, expect, vi } from 'vitest';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once, EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { coerceSettings } from '../main/settings';
vi.mock('electron', () => ({ app: { isReady: () => false }, safeStorage: {} }));
const requireLocal = createRequire(path.join(process.cwd(), 'package.json'));
const { packagedIdentity, stopBenchmarkProcess, processCpuDeltas, seedInstalledModelProfile } = requireLocal('./src/scripts/browser_benchmark_process.cjs');

describe('browser benchmark identity and process ownership', () => {
  it('seeds embedded settings accepted by the actual product parser', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'public-benchmark-settings-'));
    try {
      const source = path.join(root, 'source'), profile = path.join(root, 'profile');
      const revision = 'laya/laya-english/68f27dfe5a27a54fb2b1fefc432f43f972e90868/';
      const files = ['qwen2.5-0.5b-instruct-q4_k_m.gguf', 'showui-2b-q4_k_m.gguf', 'mmproj-Qwen2-VL-2B-Instruct-f16.gguf',
        'qwen2.5-0.5b.verified.json', 'showui-2b.verified.json', ...['laya.onnx', 'laya.onnx.data', 'laya_config.json', 'tokenizer/tokenizer.json', 'tokenizer/tokenizer_config.json'].map(file => revision + file)];
      // Tiny public files exercise cloning/settings only; no model proof.
      for (const file of files) { const destination = path.join(source, file); fs.mkdirSync(path.dirname(destination), { recursive: true }); fs.writeFileSync(destination, 'public test fixture'); }
      seedInstalledModelProfile(profile, source);
      const parsed = coerceSettings(JSON.parse(fs.readFileSync(path.join(profile, 'settings.json'), 'utf8')));
      expect(parsed).toMatchObject({ provider: 'embedded', useEmbeddedModels: true, simulateHuman: true, aiControlEnabled: false,
        allowRemoteScreenshotAnalysis: false, models: { controller: 'qwen2.5-0.5b', action: 'showui-2b' } });
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });
  it('includes native CPU without double-counting high-resolution Chromium counters', () => {
    const before = [{ pid: 1, type: 'main', cpuSeconds: 10 }, { pid: 2, type: 'native-sidecar', cpuSeconds: 30 }];
    const after = [{ pid: 1, type: 'main', cpuSeconds: 11 }, { pid: 2, type: 'native-sidecar', cpuSeconds: 30.4 }];
    const result = processCpuDeltas(before, after, [{ id: 1, cpuTime: 100 }], [{ id: 1, cpuTime: 100.2 }], 2);
    expect(result.cpuPercent).toBeCloseTo(30);
    expect(result.cpuPercentByProcessType['native-sidecar']).toBeCloseTo(20);
    expect(result.cpuCoverage).toMatchObject({ matchedProcesses: 2, chromiumCounters: 1, osCounters: 1 });
  });
  it('declares process churn and counter resets instead of treating cumulative times as interval CPU', () => {
    const result = processCpuDeltas([{ pid: 1, type: 'main', cpuSeconds: 10 }, { pid: 2, cpuSeconds: 1000 }],
      [{ pid: 1, type: 'main', cpuSeconds: 2 }, { pid: 3, type: 'native-sidecar', cpuSeconds: 900 }], [], [], 3);
    expect(result.cpuPercent).toBe(0);
    expect(result.cpuCoverage).toMatchObject({ matchedProcesses: 1, unmatchedProcesses: 1, counterRegressions: 1 });
    expect(() => processCpuDeltas([], [], [], [], 0)).toThrow();
  });
  it('uses each counter source clock when collecting metadata takes additional time', () => {
    const before = [{ pid: 1, type: 'main', cpuSeconds: 10 }, { pid: 2, type: 'native-sidecar', cpuSeconds: 30 }];
    const after = [{ pid: 1, type: 'main', cpuSeconds: 11 }, { pid: 2, type: 'native-sidecar', cpuSeconds: 30.4 }];
    const result = processCpuDeltas(before, after, [{ id: 1, cpuTime: 100 }], [{ id: 1, cpuTime: 100.2 }], { osSeconds: 2, chromiumSeconds: 4 });
    expect(result.cpuPercent).toBeCloseTo(25);
    expect(result.cpuPercentByProcessType.main).toBeCloseTo(5);
    expect(result.cpuPercentByProcessType['native-sidecar']).toBeCloseTo(20);
  });
  it.each(['darwin', 'linux', 'win32'])('hashes the selected %s bundle instead of a default release', platform => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'public-benchmark-identity-'));
    try {
      const directory = platform === 'darwin' ? path.join(root, 'Custom.app/Contents/MacOS') : root;
      const executable = path.join(directory, platform === 'win32' ? 'Custom.exe' : 'Custom');
      const resources = platform === 'darwin' ? path.resolve(directory, '../Resources') : path.join(directory, 'resources');
      const archive = path.join(resources, 'app.asar');
      const sidecar = path.join(resources, 'bin', platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent');
      fs.mkdirSync(path.dirname(archive), { recursive: true }); fs.mkdirSync(path.dirname(sidecar), { recursive: true }); fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(executable, 'public executable'); fs.writeFileSync(archive, 'first selected archive');
      fs.writeFileSync(sidecar, 'first selected sidecar');
      const first = packagedIdentity(executable, platform);
      fs.writeFileSync(archive, 'different selected archive');
      const second = packagedIdentity(executable, platform);
      expect(second.executableSha256).toBe(first.executableSha256);
      expect(second.asarSha256).not.toBe(first.asarSha256);
      expect(second.sidecarSha256).toBe(first.sidecarSha256);

      fs.writeFileSync(sidecar, 'different selected sidecar');
      const third = packagedIdentity(executable, platform);
      expect(third.asarSha256).toBe(second.asarSha256);
      expect(third.sidecarSha256).not.toBe(second.sidecarSha256);

      fs.unlinkSync(archive); expect(() => packagedIdentity(executable, platform)).toThrow();
      fs.writeFileSync(archive, 'restored selected archive');
      fs.unlinkSync(sidecar); expect(() => packagedIdentity(executable, platform)).toThrow();
      fs.writeFileSync(sidecar, 'restored selected sidecar');
      fs.unlinkSync(executable); expect(() => packagedIdentity(executable, platform)).toThrow();
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  });

  it.each([false, true])('confirms a real child exit before returning (ignores TERM=%s)', async ignoresTerm => {
    const child = spawn(process.execPath, ['-e', `process.on('SIGTERM',()=>${ignoresTerm ? '{}' : 'process.exit(0)'});console.log('ready');setInterval(()=>{},1000)`], { stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      await once(child.stdout!, 'data');
      const result = await stopBenchmarkProcess(child, 100);
      expect(result.exitConfirmed).toBe(true); expect(result.forced).toBe(ignoresTerm);
      expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
      expect(() => process.kill(child.pid!, 0)).toThrow();
    } finally { if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await once(child, 'exit'); } }
  });

  it('does not authorize profile deletion when neither signal confirms exit', async () => {
    const child = Object.assign(new EventEmitter(), { pid: 1, exitCode: null, signalCode: null, kill: vi.fn((signal: string) => { void signal; return false; }) });
    await expect(stopBenchmarkProcess(child, 5)).rejects.toThrow('exit is unconfirmed');
    expect(child.kill.mock.calls.map(call => call[0])).toEqual(['SIGTERM', 'SIGKILL']);
    expect(child.listenerCount('exit')).toBe(0); expect(child.listenerCount('close')).toBe(0);
  });
});
