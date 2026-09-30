/* eslint-disable @typescript-eslint/no-var-requires */
const { spawn, spawnSync } = require('node:child_process');
const readline = require('node:readline');
const os = require('node:os');
const path = require('node:path');

const root = path.resolve(__dirname, '../..');
const platform = process.platform;
const executable = path.resolve(process.argv[2] || path.join(root, 'target', 'release', platform === 'win32' ? 'oyvyo-agent.exe' : 'oyvyo-agent'));
const modelsDir = path.resolve(process.env.OYVYO_MODELS_DIR || path.join(os.homedir(), 'Library', 'Application Support', 'oyvyo', 'models'));
const revision = '68f27dfe5a27a54fb2b1fefc432f43f972e90868';
const runtimeName = platform === 'win32' ? 'onnxruntime.dll' : platform === 'darwin' ? 'libonnxruntime.1.30.0.dylib' : 'libonnxruntime.so.1';
const llamaName = platform === 'win32' ? 'llama-server.exe' : 'llama-server';
const userData = process.env.OYVYO_USER_DATA_DIR || path.join(os.tmpdir(), `oyvyo-laya-benchmark-${process.pid}`);
const start = process.hrtime.bigint();
let sequence = 0;
const pending = new Map();

const child = spawn(executable, [], {
  stdio: ['pipe', 'pipe', 'inherit'],
  windowsHide: true,
  env: {
    ...process.env,
    OYVYO_USER_DATA_DIR: userData,
    OYVYO_MODELS_DIR: modelsDir,
    OYVYO_LAYA_MODEL_DIR: path.join(modelsDir, 'laya', 'laya-english', revision),
    OYVYO_ONNXRUNTIME: process.env.OYVYO_ONNXRUNTIME || path.join(root, 'build-resources', 'onnxruntime', runtimeName),
    OYVYO_LLAMA_SERVER: process.env.OYVYO_LLAMA_SERVER || path.join(root, 'build-resources', 'llama-runtime', llamaName),
  },
});

if (!child.pid) throw new Error(`Unable to launch Rust sidecar: ${executable}`);

const lines = readline.createInterface({ input: child.stdout });
lines.on('line', (line) => {
  let frame;
  try {
    frame = JSON.parse(line);
  } catch {
    fail(new Error('Sidecar emitted invalid JSON on stdout'));
    return;
  }
  const request = pending.get(frame.request_id);
  if (!request) return;
  pending.delete(frame.request_id);
  clearTimeout(request.timer);
  if (frame.error) request.reject(new Error(`${frame.error.code}: ${frame.error.message}`));
  else request.resolve(frame.response);
});
child.once('error', fail);

function elapsedMs() {
  return Number(process.hrtime.bigint() - start) / 1e6;
}

function request(type, payload, timeoutMs = 10_000) {
  const requestId = `laya-benchmark-${++sequence}`;
  const promise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`Timed out waiting for ${type}`));
    }, timeoutMs);
    pending.set(requestId, { resolve, reject, timer });
  });
  child.stdin.write(`${JSON.stringify({ protocol_version: 2, request_id: requestId, type, ...(payload ? { payload } : {}) })}\n`);
  return promise;
}

function sidecarMemory() {
  if (platform === 'darwin') {
    const result = spawnSync('vmmap', ['-summary', String(child.pid)], { encoding: 'utf8' });
    if (result.status !== 0) return { error: result.stderr || 'vmmap unavailable' };
    const processStats = spawnSync('ps', ['-o', 'rss=,%cpu=', '-p', String(child.pid)], { encoding: 'utf8' });
    const [rssKb, cpuPercent] = processStats.status === 0 ? processStats.stdout.trim().split(/\s+/) : [];
    return {
      rssKb: rssKb ? Number(rssKb) : undefined,
      cpuPercent: cpuPercent ? Number(cpuPercent) : undefined,
      physicalFootprint: result.stdout.match(/^Physical footprint:\s*(.+)$/m)?.[1]?.trim(),
      physicalFootprintPeak: result.stdout.match(/^Physical footprint \(peak\):\s*(.+)$/m)?.[1]?.trim(),
    };
  }
  if (platform !== 'win32') {
    const result = spawnSync('ps', ['-o', 'rss=,%cpu=', '-p', String(child.pid)], { encoding: 'utf8' });
    if (result.status === 0) {
      const [rssKb, cpuPercent] = result.stdout.trim().split(/\s+/);
      return { rssKb: Number(rssKb), cpuPercent: Number(cpuPercent) };
    }
  }
  return { error: `Memory sampling is not implemented for ${platform}` };
}

function fail(error) {
  console.error(`[BENCH] ${error instanceof Error ? error.message : error}`);
  for (const request of pending.values()) {
    clearTimeout(request.timer);
    request.reject(error);
  }
  pending.clear();
  if (child.exitCode === null) child.kill();
  process.exitCode = 1;
}

async function main() {
  const hello = await request('hello', { supported_versions: [2] });
  if (hello?.type !== 'hello' || hello.payload?.protocol_version !== 2) {
    throw new Error('Sidecar returned an incompatible protocol handshake');
  }
  console.log(`[BENCH] protocolReadyMs=${elapsedMs().toFixed(1)}`);
  await request('laya_prepare');
  let status;
  do {
    await new Promise((resolve) => setTimeout(resolve, 250));
    status = (await request('laya_status')).payload;
  } while (!['ready', 'error'].includes(status.state));
  console.log(`[BENCH] layaState=${status.state} layaReadyMs=${elapsedMs().toFixed(1)}`);
  if (status.state !== 'ready') throw new Error(status.error || 'Laya did not become ready');
  console.log(`[BENCH] sidecarMemory=${JSON.stringify(sidecarMemory())}`);
  const shutdown = await request('shutdown');
  if (shutdown?.type !== 'shutdown_accepted') throw new Error('Sidecar did not accept graceful shutdown');
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Sidecar did not exit cleanly')), 3_000);
    child.once('exit', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(`Sidecar exited with code ${code}`));
    });
  });
  console.log('[BENCH] shutdown=clean');
}

main().catch(fail);
