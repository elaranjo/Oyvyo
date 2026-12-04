// Reproducible, privacy-safe installed-app baseline for local loopback pages.
// The report contains aggregate timings/resources only; fixture URLs and page
// content are never written to the report.
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const CDP = require('chrome-remote-interface');
const { packagedIdentity, stopBenchmarkProcess, seedInstalledModelProfile, processCpuDeltas } = require('./browser_benchmark_process.cjs');

const HOST = '127.0.0.1';
const TARGET_TAB_COUNTS = [5, 15, 30];
const repetitions = Number(process.env.OYVYO_BENCH_REPETITIONS || 3);
const fixtureTimeoutMs = Number(process.env.OYVYO_BENCH_FIXTURE_TIMEOUT_MS || 20000);
const executable = path.resolve(process.argv[2] || defaultExecutable());
const selectedPackage = packagedIdentity(executable);
const outputPath = path.resolve(process.env.OYVYO_BENCH_OUTPUT || path.join('docs', 'performance', `browser-runtime-${process.platform}-${process.arch}.json`));
const progressPath = `${outputPath}.progress.json`;
const fixture = `<!doctype html><html><head><meta charset="utf-8"><title>Oyvyo local benchmark</title><style>body{font:16px sans-serif;margin:2rem}input{padding:.5rem}</style></head><body><h1>Local browser fixture</h1><form><label>Search <input aria-label="Search" value="fixture"></label><button>Submit</button></form><main id="ready">READY</main><script>document.documentElement.dataset.ready='true'</script></body></html>`;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const observedProcessTrees = new Map();
function rememberProcessTree(rootPid, pids) {
  const seen = observedProcessTrees.get(rootPid) || new Set();
  for (const pid of pids) seen.add(pid);
  observedProcessTrees.set(rootPid, seen);
}

function defaultExecutable() {
  if (process.platform === 'darwin') return path.resolve('release/mac-arm64/Oyvyo.app/Contents/MacOS/Oyvyo');
  if (process.platform === 'win32') return path.resolve('release/win-unpacked/Oyvyo.exe');
  return path.resolve('release/linux-unpacked/oyvyo');
}

function percentile(values, percent) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(percent * sorted.length) - 1)];
}

function summarize(values) {
  const clean = values.filter((value) => Number.isFinite(value));
  if (!clean.length) return { samples: 0, p50: null, p95: null, mean: null, stddev: null, min: null, max: null };
  const mean = clean.reduce((sum, value) => sum + value, 0) / clean.length;
  const variance = clean.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / clean.length;
  return {
    samples: clean.length,
    p50: percentile(clean, 0.5),
    p95: percentile(clean, 0.95),
    mean,
    stddev: Math.sqrt(variance),
    min: Math.min(...clean),
    max: Math.max(...clean),
  };
}

function readProcessTree(rootPid) {
  if (process.platform === 'win32') {
    const script = "$all=Get-CimInstance Win32_Process; $all | ForEach-Object { $p=Get-Process -Id $_.ProcessId -ErrorAction SilentlyContinue; if($p){ [pscustomobject]@{pid=$_.ProcessId;ppid=$_.ParentProcessId;rss=$p.WorkingSet64;cpu=$p.CPU;handles=$p.HandleCount;commandLine=$_.CommandLine} } } | ConvertTo-Json -Compress";
    const raw = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    const sampledAt = performance.now();
    const all = raw ? [].concat(JSON.parse(raw)) : [];
    const byParent = new Map();
    for (const item of all) byParent.set(Number(item.pid), item);
    const pids = [Number(rootPid)];
    for (let i = 0; i < pids.length; i++) {
      for (const item of all) if (Number(item.ppid) === pids[i] && !pids.includes(Number(item.pid))) pids.push(Number(item.pid));
    }
    const tree = pids.map((pid) => byParent.get(pid)).filter(Boolean);
    rememberProcessTree(rootPid, pids);
    const rssMbByProcessType = {};
    for (const item of tree) {
      const processType = classifyProcessType(Number(item.pid), Number(rootPid), item.commandLine || '');
      rssMbByProcessType[processType] = (rssMbByProcessType[processType] || 0) + Number(item.rss || 0) / (1024 * 1024);
    }
    return {
      pids, sampledAt,
      rssBytes: tree.reduce((sum, item) => sum + Number(item.rss || 0), 0),
      cpuSeconds: tree.reduce((sum, item) => sum + Number(item.cpu || 0), 0),
      handles: tree.reduce((sum, item) => sum + Number(item.handles || 0), 0),
      rssMbByProcessType,
      processes: tree.map(item => ({ pid: Number(item.pid), cpuSeconds: Number(item.cpu || 0), type: classifyProcessType(item.pid, rootPid, item.commandLine || '') })),
    };
  }

  const raw = execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,time=,command='], { encoding: 'utf8' });
  const sampledAt = performance.now();
  const all = raw.split(/\r?\n/).map((line) => {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/);
    if (!match) return null;
    return { pid: Number(match[1]), ppid: Number(match[2]), rssKb: Number(match[3]), cpuSeconds: parseCpuTime(match[4]), commandLine: match[5] || '' };
  }).filter(Boolean);
  const byPid = new Map(all.map((item) => [item.pid, item]));
  const pids = [Number(rootPid)];
  for (let i = 0; i < pids.length; i++) {
    for (const item of all) if (item.ppid === pids[i] && !pids.includes(item.pid)) pids.push(item.pid);
  }
  const tree = pids.map((pid) => byPid.get(pid)).filter(Boolean);
  rememberProcessTree(rootPid, pids);
  const rssMbByProcessType = {};
  for (const item of tree) {
    const processType = classifyProcessType(item.pid, Number(rootPid), item.commandLine);
    rssMbByProcessType[processType] = (rssMbByProcessType[processType] || 0) + item.rssKb / 1024;
  }
  let handles = null;
  try {
    handles = pids.reduce((total, pid) => {
      if (process.platform === 'linux' && fs.existsSync(`/proc/${pid}/fd`)) return total + fs.readdirSync(`/proc/${pid}/fd`).length;
      const listing = execFileSync('lsof', ['-n', '-P', '-p', String(pid)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
      return total + Math.max(0, listing.split(/\r?\n/).filter(Boolean).length - 1);
    }, 0);
  } catch {
    handles = null;
  }
  return {
    pids, sampledAt,
    rssBytes: tree.reduce((sum, item) => sum + item.rssKb * 1024, 0),
    cpuSeconds: tree.reduce((sum, item) => sum + item.cpuSeconds, 0),
    handles,
    rssMbByProcessType,
    processes: tree.map(item => ({ pid: item.pid, cpuSeconds: item.cpuSeconds, type: classifyProcessType(item.pid, rootPid, item.commandLine) })),
  };
}

function classifyProcessType(pid, rootPid, commandLine) {
  if (Number(pid) === Number(rootPid)) return 'main';
  if (/[/\\]oyvyo-agent(?:\.exe)?(?=[\s"]|$)/.test(commandLine)) return 'native-sidecar';
  if (/[/\\]llama-server(?:\.exe)?(?=[\s"]|$)/.test(commandLine)) return 'native-model-worker';
  const chromiumType = String(commandLine).match(/(?:^|\s)--type=([^\s]+)/)?.[1];
  if (!chromiumType || chromiumType === 'browser') return 'browser';
  if (chromiumType === 'utility') {
    const utility = String(commandLine).match(/--utility-sub-type=([^\s]+)/)?.[1];
    return utility ? `utility:${utility.split('.')[0]}` : 'utility';
  }
  return chromiumType;
}

function parseCpuTime(value) {
  const parts = value.split(':').map(Number);
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  return Number(value) || 0;
}

function getOperatingSystem() {
  if (process.platform === 'darwin') {
    try {
      return {
        name: execFileSync('sw_vers', ['-productName'], { encoding: 'utf8' }).trim(),
        version: execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim(),
        build: execFileSync('sw_vers', ['-buildVersion'], { encoding: 'utf8' }).trim(),
      };
    } catch { /* use kernel release below */ }
  }
  if (process.platform === 'win32') return { name: 'Windows', version: os.release(), build: null };
  if (process.platform === 'linux') {
    try {
      const release = fs.readFileSync('/etc/os-release', 'utf8');
      const name = release.match(/^PRETTY_NAME="?([^"\n]+)"?/m)?.[1] || 'Linux';
      return { name, version: os.release(), build: null };
    } catch { /* use kernel release below */ }
  }
  return { name: process.platform, version: os.release(), build: null };
}

async function sampleResources(rootPid, browserClient, durationMs = 3000) {
  const first = readProcessTree(rootPid);
  const firstCdp = await browserClient.SystemInfo.getProcessInfo();
  const firstChromiumAt = performance.now();
  await sleep(durationMs);
  const second = readProcessTree(rootPid);
  const secondCdp = await browserClient.SystemInfo.getProcessInfo();
  const cpu = processCpuDeltas(first.processes, second.processes, firstCdp.processInfo, secondCdp.processInfo, { osSeconds: (second.sampledAt - first.sampledAt) / 1000, chromiumSeconds: (performance.now() - firstChromiumAt) / 1000 });
  return {
    rssMb: second.rssBytes / (1024 * 1024),
    ...cpu,
    processCount: second.pids.length,
    handles: second.handles,
    rssMbByProcessType: second.rssMbByProcessType,
  };
}

function summarizeByKey(samples, key) {
  const keys = [...new Set(samples.flatMap((sample) => Object.keys(sample?.[key] || {})))].sort();
  return Object.fromEntries(keys.map((name) => [name, summarize(samples.map((sample) => sample?.[key]?.[name]))]));
}

async function waitUntil(label, check, timeoutMs, app) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (app.spawnError) throw new Error(`App failed to start while waiting for ${label} (${app.spawnError.code || 'unknown'}).`);
    const result = await check().catch(() => undefined);
    if (result) return result;
    if (app.spawnError) throw new Error(`App failed to start while waiting for ${label} (${app.spawnError.code || 'unknown'}).`);
    if (app.exitCode !== null) throw new Error(`App exited with code ${app.exitCode} while waiting for ${label}.`);
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}.`);
}

async function evaluate(client, expression) {
  const { result, exceptionDetails } = await client.Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(`Renderer evaluation failed for benchmark operation: ${exceptionDetails.text || 'unknown error'}`);
  return result.value;
}

async function launchScenario(serverPort, targetCount, processLaunchOrdinal) {
  const cdpPort = 19400 + Math.floor(Math.random() * 1000);
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-runtime-bench-'));
  let modelsSeeded;
  try { modelsSeeded = seedInstalledModelProfile(userData, process.env.OYVYO_BENCH_MODELS_DIR); }
  catch (error) { fs.rmSync(userData, { recursive: true, force: true }); throw error; }
  const env = { PATH: process.platform === 'darwin' ? '/usr/bin:/bin:/usr/sbin:/sbin' : process.env.PATH,
    HOME: userData, USERPROFILE: userData, TMPDIR: userData, TEMP: userData, TMP: userData,
    LANG: process.env.LANG || 'en_US.UTF-8' };
  for (const name of ['SystemRoot', 'WINDIR', 'DISPLAY', 'WAYLAND_DISPLAY', 'XAUTHORITY', 'DBUS_SESSION_BUS_ADDRESS', 'XDG_RUNTIME_DIR']) {
    if (process.env[name]) env[name] = process.env[name];
  }
  const startedAt = performance.now();
  const app = spawn(executable, [
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${cdpPort}`,
    `--remote-debugging-address=${HOST}`,
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
    '--disable-backgrounding-occluded-windows',
    '--no-first-run',
    '--no-default-browser-check',
  ], { cwd: os.tmpdir(), env, stdio: ['ignore', 'ignore', 'ignore'] });
  app.once('error', error => { app.spawnError = error; });
  let client;
  let browserClient;
  let browserVersion;
  const timings = { tabOpenMs: [], tabSwitchMs: [], tabCloseMs: [] };
  const idleResourceSamples = [];
  const activeLoadResourceSamples = [];
  let postCloseResources;
  let startupMs;
  let result;
  let layaStatus;

  try {
    const uiTarget = await waitUntil('packaged UI', async () => {
      const targets = await CDP.List({ host: HOST, port: cdpPort });
      return targets.find((target) => target.type === 'page' && /index\.html/.test(target.url));
    }, 60000, app);
    startupMs = performance.now() - startedAt;
    client = await CDP({ host: HOST, port: cdpPort, target: uiTarget });
    browserVersion = await client.Browser.getVersion();
    const endpoint = await CDP.Version({ host: HOST, port: cdpPort });
    if (!endpoint.webSocketDebuggerUrl) throw new Error('The packaged browser did not expose its CDP browser endpoint.');
    browserClient = await CDP({ host: HOST, port: cdpPort, target: endpoint.webSocketDebuggerUrl });
    await waitUntil('preload bridge', async () => evaluate(client, `typeof window.electronBrowser?.createTab === 'function' && typeof window.electronBrowser?.closeTab === 'function'`), 20000, app);
    await waitUntil('initial browser tab', async () => evaluate(client, `document.querySelectorAll('.tab-item').length >= 1`), 20000, app);
    layaStatus = await evaluate(client, `window.electronBrowser.getLayaStatus().then(value => value.state)`);
    if (layaStatus !== 'unavailable') throw new Error('Disabled Laya unexpectedly became available.');

    const createdTabIds = [];
    for (let index = 0; index < targetCount - 1; index++) {
      const fixtureUrl = `http://${HOST}:${serverPort}/fixture/${index}`;
      const openStarted = performance.now();
      const created = await evaluate(client, `window.electronBrowser.createTab(${JSON.stringify(fixtureUrl)}).then(value => value)`);
      if (!created?.success || typeof created.tabId !== 'string') throw new Error('The packaged preload did not create a benchmark tab.');
      createdTabIds.push(created.tabId);
      await waitUntil('local fixture tab load', async () => {
        const targets = await CDP.List({ host: HOST, port: cdpPort });
        const page = targets.find((target) => target.type === 'page' && target.url === fixtureUrl);
        if (!page) return false;
        const pageClient = await CDP({ host: HOST, port: cdpPort, target: page });
        try {
          return await evaluate(pageClient, `document.documentElement.dataset.ready === 'true'`);
        } finally {
          await pageClient.close();
        }
      }, fixtureTimeoutMs, app);
      timings.tabOpenMs.push(performance.now() - openStarted);
    }

    const actualTabCount = await evaluate(client, `document.querySelectorAll('.tab-item').length`);
    if (actualTabCount !== targetCount) throw new Error(`Expected ${targetCount} tabs, got ${actualTabCount}.`);

    for (const tabId of createdTabIds) {
      const switchStarted = performance.now();
      const result = await evaluate(client, `window.electronBrowser.switchTab(${JSON.stringify(tabId)}).then(value => value)`);
      if (result?.success === false) throw new Error('Tab switch operation was rejected.');
      timings.tabSwitchMs.push(performance.now() - switchStarted);
    }

    await sleep(5000);
    for (let sample = 0; sample < 3; sample++) idleResourceSamples.push(await sampleResources(app.pid, browserClient));

    const loadStart = await evaluate(client, `(() => {
      if (window.__oyvyoBenchmarkLoadTimer) return false;
      window.__oyvyoBenchmarkLoadTicks = 0;
      window.__oyvyoBenchmarkLoadTimer = setInterval(() => {
        const until = performance.now() + 10;
        while (performance.now() < until) { /* bounded local renderer workload */ }
        window.__oyvyoBenchmarkLoadTicks += 1;
      }, 50);
      return true;
    })()`);
    if (loadStart !== true) throw new Error('Could not start the bounded renderer load fixture.');
    let activeLoadTicks;
    try {
      for (let sample = 0; sample < 3; sample++) activeLoadResourceSamples.push(await sampleResources(app.pid, browserClient, 1000));
      activeLoadTicks = await evaluate(client, 'window.__oyvyoBenchmarkLoadTicks');
      if (!Number.isSafeInteger(activeLoadTicks) || activeLoadTicks < 15) throw new Error(`Bounded renderer load fixture sustained only ${Number.isSafeInteger(activeLoadTicks) ? activeLoadTicks : 'an invalid number of'} ticks.`);
    } finally {
      await evaluate(client, `(() => { clearInterval(window.__oyvyoBenchmarkLoadTimer); delete window.__oyvyoBenchmarkLoadTimer; delete window.__oyvyoBenchmarkLoadTicks; return true; })()`);
    }

    for (const tabId of createdTabIds) {
      const closeStarted = performance.now();
      const result = await evaluate(client, `window.electronBrowser.closeTab(${JSON.stringify(tabId)}).then(value => value)`);
      if (result?.success === false) throw new Error('Tab close operation was rejected.');
      await waitUntil('tab close event', async () => evaluate(client, `document.querySelectorAll('.tab-item').length === ${targetCount - timings.tabCloseMs.length - 1}`), 10000, app);
      timings.tabCloseMs.push(performance.now() - closeStarted);
    }
    await sleep(5000);
    postCloseResources = await sampleResources(app.pid, browserClient);
    result = { targetCount, processLaunchOrdinal,
      processLaunchPhase: processLaunchOrdinal === 1 ? 'first-process-launch' : 'subsequent-process-launch',
      startupMs, layaStatus, modelsSeeded, timings, idleResourceSamples, activeLoadResourceSamples, activeLoadTicks,
      postCloseResources, browserVersion };
    return result;
  } finally {
    try { await client?.close(); } catch { /* best-effort */ }
    try { await browserClient?.close(); } catch { /* best-effort */ }
    if (app.pid) readProcessTree(app.pid);
    const shutdown = await stopBenchmarkProcess(app);
    const seen = observedProcessTrees.get(app.pid) || new Set();
    const alive = pid => { try { process.kill(pid, 0); return true; } catch (error) { return error.code !== 'ESRCH'; } };
    const deadline = Date.now() + 5000;
    while ([...seen].some(alive) && Date.now() < deadline) await sleep(50);
    if ([...seen].some(alive)) throw new Error('Benchmark descendants remain live; retain the temporary profile');
    shutdown.observedProcessesExited = seen.size;
    observedProcessTrees.delete(app.pid);
    if (result) result.shutdown = shutdown;
    fs.rmSync(userData, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    if (result) result.temporaryProfileRemovedAfterExit = !fs.existsSync(userData);
  }
}

async function main() {
  if (!executable || !fs.existsSync(executable)) throw new Error(`Packaged app executable not found: ${executable || '(none)'}`);
  if (!Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 10) throw new Error('OYVYO_BENCH_REPETITIONS must be an integer from 1 to 10.');
  if (!Number.isSafeInteger(fixtureTimeoutMs) || fixtureTimeoutMs < 5000 || fixtureTimeoutMs > 120000) throw new Error('OYVYO_BENCH_FIXTURE_TIMEOUT_MS must be an integer from 5000 to 120000.');
  const server = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(fixture);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, HOST, resolve);
  });
  const serverPort = server.address().port;
  const runs = [];
  try {
    for (const targetCount of TARGET_TAB_COUNTS) {
      for (let repetition = 0; repetition < repetitions; repetition++) {
        runs.push(await launchScenario(serverPort, targetCount, runs.length + 1));
        fs.mkdirSync(path.dirname(outputPath), { recursive: true });
        fs.writeFileSync(progressPath, JSON.stringify({ complete: false, selectedPackage, runs }, null, 2), { mode: 0o600 });
        console.error(`Completed ${targetCount}-tab run ${repetition + 1}/${repetitions}.`);
      }
    }
  } finally {
    server.close();
  }

  const cpu = os.cpus();
  const finalPackage = packagedIdentity(executable);
  if (JSON.stringify(finalPackage) !== JSON.stringify(selectedPackage)) throw new Error('Selected benchmark package changed during measurement');
  const packagedAsarSha256 = selectedPackage.asarSha256;
  let sourceDirty = null;
  try { sourceDirty = Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()); } catch { /* provenance is optional outside a git checkout */ }
  const report = {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    sourceRevision: (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return null; } })(),
    sourceDirty,
    candidate: selectedPackage,
    packagedAsarSha256,
    packagedExecutableSha256: selectedPackage.executableSha256,
    platform: process.platform,
    architecture: process.arch,
    host: {
      osRelease: os.release(),
      cpuModel: cpu[0]?.model || 'unknown',
      logicalCores: cpu.length,
      totalMemoryMb: Math.round(os.totalmem() / (1024 * 1024)),
    },
    operatingSystem: getOperatingSystem(),
    osRelease: os.release(),
    cpuModel: cpu[0]?.model || 'unknown',
    cpuLogicalCores: cpu.length,
    memoryTotalMb: Math.round(os.totalmem() / (1024 * 1024)),
    browserBuild: runs[0]?.browserVersion ? {
      product: runs[0].browserVersion.product,
      protocolVersion: runs[0].browserVersion.protocolVersion,
      userAgent: runs[0].browserVersion.userAgent,
    } : null,
    repetitions,
    startupByProcessLaunchPhase: {
      firstProcessLaunch: runs[0] ? { samples: 1, startupMs: runs[0].startupMs, targetTabs: runs[0].targetCount } : null,
      subsequentFreshProcesses: summarize(runs.slice(1).map(run => run.startupMs)),
      classification: 'first versus later packaged process launch in this job; every run has a fresh app process and profile',
      limitations: 'OS disk caches are uncontrolled and not cleared. This is not a cold-boot measurement; subsequent samples may differ by tab scenario and system load.',
    },
    processShutdowns: runs.map(run => ({ targetCount: run.targetCount, ...run.shutdown, temporaryProfileRemovedAfterExit: run.temporaryProfileRemovedAfterExit })),
    methodology: {
      app: 'packaged production build',
      fixture: 'deterministic loopback HTTP page; no external network or user data',
      agent: 'agent panel closed; no model inference requested; browser tab workload is measured separately from chat delivery',
      startup: 'spawn to first packaged index.html CDP target',
      modelProfile: process.env.OYVYO_BENCH_MODELS_DIR ? 'Installed Qwen0.5B/ShowUI/Laya files cloned into fresh private profiles; Laya ready before tab scenarios, agent panel closed; no agent inference' : 'Fresh profile without staged models',
      cacheState: 'Every measurement uses a fresh process and profile. The first process launch is reported separately from later launches; OS file cache is uncontrolled, not a cold operating-system boot.',
      tabOpen: 'preload createTab invocation through fixture DOM ready',
      tabSwitch: 'preload switchTab invocation round trip',
      tabClose: 'preload closeTab invocation through tab list count update',
      resourceSampling: 'Five-second settle after tab creation and closure; three 3-second idle samples and one post-close sample. RSS/process count/handles cover the OS descendant tree; shared RSS pages may be counted more than once. CPU sums per-PID deltas, using Chromium high-resolution counters where available and OS counters for native sidecar/workers, with separate elapsed clocks for each counter source. CPU is percent of one logical core and may exceed 100. Endpoint sampling can miss short-lived processes; raw coverage is retained in the progress report.',
      activeLoad: 'After idle samples, one bounded 10ms/50ms JavaScript workload runs in the browser UI renderer while three 1-second OS/Chromium process-tree samples are collected. Benchmark-only Chromium switches disable timer throttling, renderer backgrounding, and occlusion backgrounding so hidden-window scheduling does not erase the fixture; the agent panel stays closed and no provider request is made. This is a controlled renderer CPU stress fixture, not normal idle behavior or agent/network workload.',
      processProfiles: 'RSS and CPU share OS-derived labels, including native-sidecar and native-model-worker. OS CPU precision and classification depend on host; process churn/counter resets are reported rather than imputed.',
      reportPrivacy: 'No fixture URL, profile identifier, credentials, or page content is recorded.',
    },
    scenarios: TARGET_TAB_COUNTS.map((targetCount) => {
      const scenarioRuns = runs.filter((run) => run.targetCount === targetCount);
      const all = (selector) => scenarioRuns.flatMap(selector);
      const resources = all((run) => run.idleResourceSamples);
      const activeLoad = all((run) => run.activeLoadResourceSamples);
      const postClose = scenarioRuns.map((run) => run.postCloseResources);
      return {
        tabs: targetCount,
        startupMs: summarize(scenarioRuns.map((run) => run.startupMs)),
        tabOpenMs: summarize(all((run) => run.timings.tabOpenMs)),
        tabSwitchMs: summarize(all((run) => run.timings.tabSwitchMs)),
        tabCloseMs: summarize(all((run) => run.timings.tabCloseMs)),
        rssMb: summarize(resources.map((sample) => sample.rssMb)),
        cpuPercent: summarize(resources.map((sample) => sample.cpuPercent)),
        processCount: summarize(resources.map((sample) => sample.processCount)),
        openHandles: summarize(resources.map((sample) => sample.handles)),
        processProfiles: {
          rssMbByProcessType: summarizeByKey(resources, 'rssMbByProcessType'),
          cpuPercentByProcessType: summarizeByKey(resources, 'cpuPercentByProcessType'),
        },
        underRendererCpuLoad: {
          workloadTicks: summarize(scenarioRuns.map((run) => run.activeLoadTicks)),
          rssMb: summarize(activeLoad.map((sample) => sample.rssMb)),
          cpuPercent: summarize(activeLoad.map((sample) => sample.cpuPercent)),
          processCount: summarize(activeLoad.map((sample) => sample.processCount)),
          rssMbByProcessType: summarizeByKey(activeLoad, 'rssMbByProcessType'),
          cpuPercentByProcessType: summarizeByKey(activeLoad, 'cpuPercentByProcessType'),
        },
        afterClosingTabs: {
          rssMb: summarize(postClose.map((sample) => sample.rssMb)),
          cpuPercent: summarize(postClose.map((sample) => sample.cpuPercent)),
          processCount: summarize(postClose.map((sample) => sample.processCount)),
          openHandles: summarize(postClose.map((sample) => sample.handles)),
          rssMbByProcessType: summarizeByKey(postClose, 'rssMbByProcessType'),
        },
      };
    }),
  };

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  fs.rmSync(progressPath, { force: true });
  console.log(JSON.stringify({ status: 'passed', reportPath: outputPath, platform: process.platform, repetitions }, null, 2));
}

main().catch((error) => {
  console.error(`Browser runtime benchmark failed: ${error.stack || error}`);
  process.exitCode = 1;
});
