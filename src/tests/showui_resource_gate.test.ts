import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
const requireLocal = createRequire(path.join(process.cwd(), 'package.json'));
const gate = requireLocal('./src/scripts/showui_resource_gate.cjs');
// Declared synthetic inputs exercise the comparator. Real baseline replay is
// a separate CLI evidence run; no fixture is a real-model acceptance receipt.
function dataset() {
  const phase = (kind: string, pid: number) => ({ kind, workerPid: pid, elapsedMs: 100, observedRssPeakMiB: 200, observedWorkerRssPeakMiB: 100, resourceSamples: 3, nonemptyGroundingOutput: true, answerSha256: 'a'.repeat(64), statusProbes: [{ elapsedMs: 1, state: 'ready', pendingAtEnd: true }], endpointCpu: { cpuPercent: 50, cpuCoverage: { counterRegressions: 0, unmatchedProcesses: kind === 'cold-worker' ? 1 : 0, matchedProcesses: 3 } } });
  return { sealSha256: 'b'.repeat(64), environment: { architecture: 'arm64', system: 'macOS', version: 'synthetic' }, protocol: { producer: 'fixture-protocol', models: 'fixture-models' }, runs: [1, 2, 3].map(pid => ({ passed: true, normalNativeExit: true, profileRemovedAfterExit: true, frozenInputsUnchanged: true, remainingOwnedPids: [], panelOpenDidNotLoadVision: true, workerGoneBeforeSidecarExit: true, layaGoldenBefore: true, layaGoldenAfter: true, actualSdkNativeShowuiLaya: true, actualBrowserOrMainUi: false, qualityAssessed: false, samplingIntervalMs: 200, host: { node: 'fixture-node', cpu: 'fixture-cpu', platform: 'darwin', arch: 'arm64', logicalCores: 10, totalMemoryMiB: 16384 }, phases: [phase('cold-worker', pid), phase('warm-worker', pid), phase('warm-worker', pid)], closedPanelReleaseMs: 30 })) };
}
describe('local ShowUI regression comparator, synthetic contract inputs', () => {
  it('computes nearest-rank without changing the caller values', () => {
    const values = [4, 1, 3, 2]; expect(gate.stats(values)).toMatchObject({ n: 4, p50: 2, p95: 4, max: 4 }); expect(values).toEqual([4, 1, 3, 2]);
  });
  it('bounds every mandatory dimension with dispersion and declared sampling-period floor', () => {
    const p = gate.policy(dataset()); expect(Object.keys(p.dimensions)).toHaveLength(10); expect(p.dimensions['release.elapsedMs'].p95).toBe(230); expect(p.dimensions['warm-worker.elapsedMs'].p95).toBe(120);
  });
  it('a same-seal replay is explicit and never authorizes release', () => {
    const a = dataset(); expect(gate.compare(a, a, gate.policy(a))).toMatchObject({ status: 'within-baseline', replayOnly: true, releaseAcceptance: false, publicationAuthorized: false });
  });
  it.each(gate.DIMENSIONS as Array<{ phase: string; metric: string }>)('blocks regression of $phase.$metric', ({ phase, metric }) => {
    const a = dataset(), b = dataset(); b.sealSha256 = 'c'.repeat(64);
    for (const r of b.runs) {
      if (phase === 'release') r.closedPanelReleaseMs = 1000;
      for (const p of r.phases.filter(p => p.kind === phase)) {
        if (metric === 'statusMs') p.statusProbes[0].elapsedMs = 1000;
        else if (metric === 'cpuPercent') p.endpointCpu.cpuPercent = 1000;
        else if (metric === 'observedWorkerRssPeakMiB') { p.observedWorkerRssPeakMiB = 1000; p.observedRssPeakMiB = 2000; }
        else (p as any)[metric] = 1000;
      }
    }
    const result = gate.compare(a, b, gate.policy(a)); expect(result.status).toBe('regression'); expect(result.regressions.some((r: any) => r.dimension === `${phase}.${metric}`)).toBe(true);
  });
  it.each(['cpu', 'node', 'logicalCores', 'totalMemoryMiB'])('refuses changed host %s', field => {
    const a = dataset(), b = dataset(); for (const r of b.runs) (r.host as any)[field] = typeof (r.host as any)[field] === 'number' ? 1 : 'changed'; expect(gate.compare(a, b, gate.policy(a)).status).toBe('incompatible');
  });
  it.each(['protocol', 'environment'])('refuses changed %s', field => {
    const a = dataset(), b = dataset(); (b as any)[field] = { changed: true }; expect(gate.compare(a, b, gate.policy(a)).status).toBe('incompatible');
  });
  it.each(['round', 'phase', 'pid', 'lifecycle', 'failed', 'cpu', 'status', 'nan', 'zero', 'scope', 'samples'])('refuses insufficient or malformed %s evidence', variant => {
    const a = dataset(), b = dataset(), r = b.runs[0], p = r.phases[1];
    if (variant === 'round') b.runs.pop(); if (variant === 'phase') r.phases.pop(); if (variant === 'pid') b.runs[1].phases.forEach(p => { p.workerPid = 1; });
    if (variant === 'lifecycle') r.workerGoneBeforeSidecarExit = false; if (variant === 'failed') r.passed = false; if (variant === 'cpu') p.endpointCpu.cpuCoverage.unmatchedProcesses = 1;
    if (variant === 'status') p.statusProbes[0].pendingAtEnd = false; if (variant === 'nan') p.elapsedMs = NaN; if (variant === 'zero') p.elapsedMs = 0; if (variant === 'scope') r.actualBrowserOrMainUi = true; if (variant === 'samples') p.resourceSamples = 0;
    expect(gate.compare(a, b, gate.policy(a)).status).toBe('incompatible');
  });
  it('cannot delete or relax a mandatory bound', () => {
    const a = dataset(), p = gate.policy(a); delete p.dimensions['cold-worker.elapsedMs']; expect(gate.compare(a, a, p).status).toBe('incompatible');
  });
  it('fails closed for a missing candidate digest', () => {
    const a = dataset(), b = dataset(); b.sealSha256 = ''; expect(gate.compare(a, b, gate.policy(a)).status).toBe('incompatible');
  });
  it('loads pinned bytes after relocation and still rejects tampering, ambiguous refs and symlinks', () => {
    const real = 'docs/evidence/complete-agent-architecture/macos-showui-resource-baseline';
    const crypto = requireLocal('node:crypto'), digest = (p: string) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    const h = digest(path.join(real, 'validation.json'));
    expect(gate.load(real, h).runs).toHaveLength(3); expect(() => gate.load(real, 'f'.repeat(64))).toThrow('seal_integrity');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'public-showui-relocated-')), root = path.join(tmp, path.basename(real));
    try {
      for (const name of ['validation.json', 'environment.json', 'artifacts-after.json', ...[1, 2, 3].map(n => `round-${n}/results.json`)]) {
        const dest = path.join(root, name); fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.copyFileSync(path.join(real, name), dest);
      }
      expect(gate.load(root, h).runs).toHaveLength(3);
      const file = path.join(root, 'round-1/results.json'), original = fs.readFileSync(file); fs.appendFileSync(file, ' ');
      expect(() => gate.load(root, h)).toThrow('dataset_integrity'); fs.writeFileSync(file, original);
      const manifest = path.join(root, 'validation.json'), seal = JSON.parse(fs.readFileSync(manifest, 'utf8'));
      seal.evidenceSha256[`/alternate/${path.basename(real)}/round-1/results.json`] = digest(file); fs.writeFileSync(manifest, JSON.stringify(seal));
      expect(() => gate.load(root, digest(manifest))).toThrow('dataset_integrity');
      fs.copyFileSync(path.join(real, 'validation.json'), manifest);
      const alias = path.join(tmp, 'owned-public-fixture.json'); fs.writeFileSync(alias, original); fs.unlinkSync(file); fs.symlinkSync(alias, file);
      expect(() => gate.load(root, h)).toThrow('dataset_symlink');
    } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  });
  it('CLI refuses a tampered seal rather than producing a passing result', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'public-showui-gate-'));
    try { fs.writeFileSync(path.join(root, 'validation.json'), '{}'); const r = spawnSync(process.execPath, ['src/scripts/showui_resource_gate.cjs', 'policy', root, 'a'.repeat(64), path.join(root, 'out.json')], { encoding: 'utf8' }); expect(r.status).toBe(1); expect(r.stderr).toContain('resource_gate_input_invalid'); expect(fs.existsSync(path.join(root, 'out.json'))).toBe(false); } finally { fs.rmSync(root, { recursive: true }); }
  });
});
