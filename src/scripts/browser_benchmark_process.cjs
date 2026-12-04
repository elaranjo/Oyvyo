const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

function packagedIdentity(executable, platform = process.platform) {
  const directory = path.dirname(path.resolve(executable));
  const resources = platform === 'darwin' ? path.resolve(directory, '../Resources') : path.join(directory, 'resources');
  const archive = path.join(resources, 'app.asar');
  const sidecar = path.join(resources, 'bin', platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent');
  const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const appAsarSha256 = digest(archive);
  return { executableSha256: digest(executable), asarSha256: appAsarSha256, appAsarSha256, sidecarSha256: digest(sidecar) };
}

const terminal = child => child.exitCode !== null || child.signalCode !== null;
function waitForTerminal(child, timeoutMs) {
  if (terminal(child)) return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer);
      child.removeListener('exit', finish);
      child.removeListener('close', finish);
      resolve(terminal(child));
    };
    const timer = setTimeout(finish, timeoutMs);
    child.once('exit', finish);
    child.once('close', finish);
  });
}

async function stopBenchmarkProcess(child, timeoutMs = 5000) {
  if (!child.pid) return { exitConfirmed: true, notSpawned: true, forced: false };
  let forced = false;
  if (!terminal(child)) {
    child.kill('SIGTERM');
    if (!await waitForTerminal(child, timeoutMs)) {
      forced = true;
      child.kill('SIGKILL');
      if (!await waitForTerminal(child, timeoutMs)) throw new Error('Benchmark process exit is unconfirmed; retain its temporary profile');
    }
  }
  return { exitConfirmed: true, forced, exitCode: child.exitCode, signalCode: child.signalCode };
}

function seedInstalledModelProfile(userData, source) {
  if (!source) return false;
  const revision = '68f27dfe5a27a54fb2b1fefc432f43f972e90868';
  const files = ['qwen2.5-0.5b-instruct-q4_k_m.gguf', 'showui-2b-q4_k_m.gguf',
    'mmproj-Qwen2-VL-2B-Instruct-f16.gguf', 'qwen2.5-0.5b.verified.json', 'showui-2b.verified.json',
    ...['laya.onnx', 'laya.onnx.data', 'laya_config.json', 'tokenizer/tokenizer.json', 'tokenizer/tokenizer_config.json']
      .map(file => path.join('laya', 'laya-english', revision, file))];
  for (const file of files) {
    const destination = path.join(userData, 'models', file);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    // Explicitly fail if cloning is unavailable; never fill the disk with an
    // unnoticed fallback copy of several GB per fresh benchmark profile.
    if (process.platform === 'darwin') execFileSync('/bin/cp', ['-c', path.join(source, file), destination]);
    else fs.copyFileSync(path.join(source, file), destination, fs.constants.COPYFILE_FICLONE_FORCE);
  }
  fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({
    provider: 'embedded', useEmbeddedModels: true, aiControlEnabled: false,
    ollamaUrl: 'http://127.0.0.1:11434', simulateHuman: true,
    allowRemoteScreenshotAnalysis: false, language: 'en',
    models: { controller: 'qwen2.5-0.5b', planning: 'qwen2.5-0.5b', action: 'showui-2b', perception: 'showui-2b' },
  }), { mode: 0o600 });
  return true;
}

function processCpuDeltas(first, second, firstChromium, secondChromium, elapsedSeconds) {
  const seconds = typeof elapsedSeconds === 'number' ? { osSeconds: elapsedSeconds, chromiumSeconds: elapsedSeconds } : elapsedSeconds;
  if (!seconds || ![seconds.osSeconds, seconds.chromiumSeconds].every(value => Number.isFinite(value) && value > 0)) throw new Error('CPU sample duration must be positive');
  const old = new Map(first.map(row => [row.pid, row]));
  const cdpBefore = new Map(firstChromium.map(row => [Number(row.id), row.cpuTime]));
  const cdpAfter = new Map(secondChromium.map(row => [Number(row.id), row.cpuTime]));
  const byType = {};
  const coverage = { matchedProcesses: 0, observedProcesses: second.length, unmatchedProcesses: 0, chromiumCounters: 0, osCounters: 0, counterRegressions: 0 };
  for (const row of second) {
    const prior = old.get(row.pid);
    if (!prior) { coverage.unmatchedProcesses++; continue; }
    coverage.matchedProcesses++;
    const chromium = Number.isFinite(cdpBefore.get(row.pid)) && Number.isFinite(cdpAfter.get(row.pid));
    const delta = chromium ? cdpAfter.get(row.pid) - cdpBefore.get(row.pid) : row.cpuSeconds - prior.cpuSeconds;
    if (chromium) coverage.chromiumCounters++; else coverage.osCounters++;
    if (delta < 0) coverage.counterRegressions++;
    byType[row.type] = (byType[row.type] || 0) + Math.max(0, delta) * 100 / (chromium ? seconds.chromiumSeconds : seconds.osSeconds);
  }
  return { cpuPercent: Object.values(byType).reduce((sum, value) => sum + value, 0), cpuPercentByProcessType: byType, cpuCoverage: coverage, cpuSampleSeconds: seconds };
}

function parseWindowsProcessSnapshot(stdout, rootPid, sampledAt) {
  let parsed;
  try { parsed = JSON.parse(stdout); } catch { throw new Error('Windows process snapshot was not valid JSON'); }
  const source = Array.isArray(parsed) ? parsed : [parsed];
  const rows = source.flatMap(item => {
    if (!item || typeof item !== 'object') return [];
    const pid = Number(item.ProcessId), parent = Number(item.ParentProcessId);
    const workingSet = Number(item.WorkingSetSize), kernel = Number(item.KernelModeTime), user = Number(item.UserModeTime);
    if (![pid, parent].every(Number.isSafeInteger) || pid <= 0 || parent < 0 ||
        ![workingSet, kernel, user].every(Number.isFinite) || workingSet < 0 || kernel < 0 || user < 0) return [];
    const name = typeof item.Name === 'string' ? item.Name : '';
    const commandLine = typeof item.CommandLine === 'string' ? item.CommandLine : '';
    const type = pid === rootPid ? 'main' : /(?:^|[\\/])oyvyo-agent(?:\.exe)?$/i.test(name) ? 'native-sidecar'
      : /(?:^|[\\/])llama-server(?:\.exe)?$/i.test(name) ? 'native-model-worker'
      : (commandLine.match(/(?:^|\s)--type=([^\s]+)/)?.[1] || 'other');
    return [{ pid, parent, rssMb: workingSet / (1024 * 1024), cpuSeconds: (kernel + user) / 10_000_000, type }];
  });
  const ids = new Set([rootPid]);
  for (let count = -1; count !== ids.size;) { count = ids.size; for (const row of rows) if (ids.has(row.parent)) ids.add(row.pid); }
  const processes = rows.filter(row => ids.has(row.pid));
  if (!processes.some(row => row.pid === rootPid)) throw new Error('Packaged browser process was not sampled');
  const rssMbByProcessType = {};
  for (const row of processes) rssMbByProcessType[row.type] = (rssMbByProcessType[row.type] || 0) + row.rssMb;
  return { sampledAt, processes, rssMb: processes.reduce((sum, row) => sum + row.rssMb, 0), rssMbByProcessType };
}

function startupCpuMetrics(samples) {
  if (!Array.isArray(samples) || samples.length < 2) throw new Error('Startup CPU requires at least two process-tree samples');
  const sampleSeconds = (samples.at(-1).sampledAt - samples[0].sampledAt) / 1000;
  if (!Number.isFinite(sampleSeconds) || sampleSeconds <= 0) throw new Error('Startup CPU sample duration must be positive');
  const byPid = new Map();
  for (let index = 0; index < samples.length; index++) {
    for (const row of samples[index].processes || []) {
      const record = byPid.get(row.pid) || { type: row.type, first: null, last: null, observations: 0 };
      if (!record.first) record.first = { cpuSeconds: row.cpuSeconds, sampleIndex: index };
      record.last = { cpuSeconds: row.cpuSeconds, sampleIndex: index };
      record.type = row.type;
      record.observations++;
      byPid.set(row.pid, record);
    }
  }
  const cpuSecondsByProcessType = {};
  const measuredPids = [];
  for (const [pid, record] of byPid) {
    if (record.observations < 2 || record.last.sampleIndex === record.first.sampleIndex) continue;
    const delta = record.last.cpuSeconds - record.first.cpuSeconds;
    if (delta < 0) continue;
    cpuSecondsByProcessType[record.type] = (cpuSecondsByProcessType[record.type] || 0) + delta;
    measuredPids.push(pid);
  }
  const cpuPercentByProcessType = Object.fromEntries(Object.entries(cpuSecondsByProcessType)
    .map(([type, seconds]) => [type, seconds * 100 / sampleSeconds]));
  return {
    cpuPercent: Object.values(cpuPercentByProcessType).reduce((sum, value) => sum + value, 0),
    cpuPercentByProcessType,
    cpuCoverage: { observedProcessPids: byPid.size, measuredProcessPids: measuredPids.length, unmatchedOrShortLivedPids: byPid.size - measuredPids.length },
    cpuSampleSeconds: sampleSeconds,
    cpuSource: 'ps per-process cumulative CPU time; process contributes only after it appears in at least two samples',
  };
}

function summarizeResourceWindow(samples) {
  if (!Array.isArray(samples) || samples.length < 2) throw new Error('Resource window requires at least two samples');
  const distribution = values => {
    if (!values.length || values.some(value => !Number.isFinite(value))) throw new Error('Resource samples must be finite');
    const sorted = [...values].sort((a, b) => a - b);
    const quantile = q => {
      const index = (sorted.length - 1) * q;
      const lower = Math.floor(index), upper = Math.ceil(index);
      return sorted[lower] + (sorted[upper] - sorted[lower]) * (index - lower);
    };
    const mean = sorted.reduce((sum, value) => sum + value, 0) / sorted.length;
    const standardDeviation = Math.sqrt(sorted.reduce((sum, value) => sum + (value - mean) ** 2, 0) / sorted.length);
    return { samples: sorted.length, p50: quantile(0.5), p95: quantile(0.95), min: sorted[0], max: sorted.at(-1), standardDeviation };
  };
  const cpuIntervals = [];
  for (let index = 1; index < samples.length; index++) {
    const before = samples[index - 1], after = samples[index];
    const elapsedSeconds = (after.sampledAt - before.sampledAt) / 1000;
    if (!Number.isFinite(elapsedSeconds) || elapsedSeconds <= 0) throw new Error('Resource sample interval must be positive');
    cpuIntervals.push({ elapsedSeconds, ...processCpuDeltas(before.processes, after.processes, [], [], elapsedSeconds) });
  }
  const types = new Set(samples.flatMap(sample => Object.keys(sample.rssMbByProcessType || {})));
  return {
    sampleCount: samples.length,
    intervalCount: cpuIntervals.length,
    windowSeconds: (samples.at(-1).sampledAt - samples[0].sampledAt) / 1000,
    maximumSampleGapMs: Math.max(...cpuIntervals.map(interval => interval.elapsedSeconds * 1000)),
    rssMb: distribution(samples.map(sample => sample.rssMb)),
    rssMbByProcessType: Object.fromEntries([...types].map(type => [type, distribution(samples.map(sample => sample.rssMbByProcessType?.[type] || 0))])),
    cpuPercent: distribution(cpuIntervals.map(interval => interval.cpuPercent)),
    cpuCoverage: cpuIntervals.map(interval => interval.cpuCoverage),
    cpuSource: 'ps per-process cumulative CPU deltas between adjacent process-tree samples; short-lived and unmatched processes can be omitted',
  };
}

function projectResourceTimeline(samples) {
  if (!Array.isArray(samples) || samples.length < 2) throw new Error('Resource timeline requires at least two samples');
  const startedAt = samples[0]?.sampledAt;
  if (!Number.isFinite(startedAt)) throw new Error('Resource timeline start must be finite');
  let previousAt = startedAt - 1;
  let previousRendererAt = startedAt - 1;
  const processTypes = new Set(['main', 'native-sidecar', 'native-model-worker', 'renderer', 'gpu-process', 'utility', 'zygote', 'other']);
  return samples.map(sample => {
    if (!Number.isFinite(sample?.sampledAt) || sample.sampledAt <= previousAt || !Number.isFinite(sample.rssMb) || sample.rssMb < 0 ||
        !Array.isArray(sample.processes) || !sample.rssMbByProcessType || typeof sample.rssMbByProcessType !== 'object' ||
        (sample.rendererJsHeapUsedMiB !== undefined && (!Number.isFinite(sample.rendererJsHeapUsedMiB) || sample.rendererJsHeapUsedMiB < 0 ||
          !Number.isFinite(sample.rendererJsHeapSampledAt) || sample.rendererJsHeapSampledAt < sample.sampledAt || sample.rendererJsHeapSampledAt <= previousRendererAt)) ||
        Object.values(sample.rssMbByProcessType).some(value => !Number.isFinite(value) || value < 0)) {
      throw new Error('Resource timeline sample is invalid');
    }
    previousAt = sample.sampledAt;
    if (Number.isFinite(sample.rendererJsHeapSampledAt)) previousRendererAt = sample.rendererJsHeapSampledAt;
    const rssMbByProcessType = {};
    for (const [type, value] of Object.entries(sample.rssMbByProcessType)) {
      const safeType = processTypes.has(type) ? type : 'other';
      rssMbByProcessType[safeType] = (rssMbByProcessType[safeType] || 0) + value;
    }
    return { elapsedMs: sample.sampledAt - startedAt, rssMiB: sample.rssMb,
      processCount: sample.processes.length, rssMiBByProcessType: rssMbByProcessType,
      ...(Number.isFinite(sample.rendererJsHeapUsedMiB) ? { rendererJsHeapUsedMiB: sample.rendererJsHeapUsedMiB,
        rendererJsHeapElapsedMs: sample.rendererJsHeapSampledAt - startedAt } : {}),
      nativeSidecarPresent: sample.processes.some(process => process.type === 'native-sidecar') };
  });
}

function rendererJsHeapUsedMiB(metrics) {
  if (!Array.isArray(metrics)) return null;
  const value = metrics.find(metric => metric?.name === 'JSHeapUsedSize')?.value;
  return Number.isFinite(value) && value >= 0 ? value / (1024 * 1024) : null;
}

module.exports = { packagedIdentity, stopBenchmarkProcess, seedInstalledModelProfile, processCpuDeltas, parseWindowsProcessSnapshot, startupCpuMetrics, summarizeResourceWindow, projectResourceTimeline, rendererJsHeapUsedMiB };
