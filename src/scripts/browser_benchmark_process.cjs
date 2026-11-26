const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

function packagedIdentity(executable, platform = process.platform) {
  const directory = path.dirname(path.resolve(executable));
  const archive = platform === 'darwin'
    ? path.resolve(directory, '../Resources/app.asar')
    : path.join(directory, 'resources', 'app.asar');
  const digest = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  return { executableSha256: digest(executable), asarSha256: digest(archive) };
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

module.exports = { packagedIdentity, stopBenchmarkProcess, seedInstalledModelProfile, processCpuDeltas };
