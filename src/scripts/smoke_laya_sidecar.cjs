/* eslint-disable @typescript-eslint/no-var-requires */
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');

const [binaryArg, modelDirArg, runtimeArg] = process.argv.slice(2);
if (!binaryArg || !modelDirArg || !runtimeArg) {
  console.error('Usage: node smoke_laya_sidecar.cjs <oyvyo-agent> <laya-model-dir> <onnxruntime-library>');
  process.exit(2);
}

const child = spawn(path.resolve(binaryArg), [], {
  stdio: ['pipe', 'pipe', 'inherit'],
  windowsHide: true,
  env: {
    ...process.env,
    OYVYO_LAYA_MODEL_DIR: path.resolve(modelDirArg),
    OYVYO_ONNXRUNTIME: path.resolve(runtimeArg),
  },
});
const pending = new Map();
const lines = readline.createInterface({ input: child.stdout });
let sequence = 0;
lines.on('line', (line) => {
  let envelope;
  try { envelope = JSON.parse(line); } catch { fail(new Error('Malformed JSON on sidecar stdout')); return; }
  const request = pending.get(envelope.request_id);
  if (!request) return;
  pending.delete(envelope.request_id);
  clearTimeout(request.timer);
  if (envelope.error) request.reject(new Error(`${envelope.error.code}: ${envelope.error.message}`));
  else request.resolve(envelope.response);
});
child.once('error', fail);
child.once('exit', (code) => {
  if (pending.size) fail(new Error(`Sidecar exited before replying (${code})`));
});

function request(type, payload, timeoutMs = 10_000) {
  const requestId = `laya-smoke-${++sequence}`;
  const promise = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(requestId);
      reject(new Error(`Timed out waiting for ${type}`));
    }, timeoutMs);
    pending.set(requestId, { resolve, reject, timer });
  });
  child.stdin.write(`${JSON.stringify({ protocol_version: 2, request_id: requestId, type, ...(payload === undefined ? {} : { payload }) })}\n`);
  return promise;
}

function fail(error) {
  console.error(`Laya sidecar smoke failed: ${error instanceof Error ? error.message : error}`);
  for (const request of pending.values()) { clearTimeout(request.timer); request.reject(error); }
  pending.clear();
}

async function main() {
  const hello = await request('hello', { supported_versions: [2] });
  if (hello?.type !== 'hello' || !hello.payload.capabilities.includes('laya.permanent-decision')) throw new Error('Invalid sidecar handshake or missing Laya capability');
  console.log('Sidecar handshake and Laya capability passed.');
  let status;
  for (let attempt = 0; attempt < 180; attempt += 1) {
    status = (await request('laya_status')).payload;
    if (attempt === 0) console.log(`Laya started in state ${status.state}.`);
    if (status.state === 'ready') break;
    if (status.state === 'error') throw new Error(status.error || 'Laya preparation failed');
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  if (status?.state !== 'ready') throw new Error('Laya did not become ready within 180 seconds');
  const decision = await request('laya_decide', {
    state: { stage: 'pre-execution', actionType: 'click', targetName: 'Continue', targetRole: 'button' },
    questions: {
      status: { type: 'choice', instructions: 'Is the target element ready and unblocked for immediate interaction?', options: {
        ready: 'Target element exists, is visible, and ready for action.',
        blocked: 'Target element is obscured, disabled, loading, or not ready.',
      } },
      obstacle: { type: 'choice', instructions: 'Determine if there is a blocking overlay, cookie consent modal, or CAPTCHA.', options: {
        cookie: 'Cookie consent, GDPR banner, or privacy terms popup blocking the page.',
        login: 'Login or authentication modal blocking full view.',
        captcha: 'CAPTCHA or bot verification prompt detected.',
        none: 'No blocking overlays; page is clear for normal interaction.',
      } },
    },
  }, 90_000);
  if (decision?.type !== 'laya_decision') throw new Error('Sidecar returned no typed Laya decision');
  const answers = decision.payload.result.answers;
  const ready = answers.status?.probabilities?.ready;
  const clear = answers.obstacle?.probabilities?.none;
  if (answers.status?.choice !== 'ready' || answers.obstacle?.choice !== 'none' || Math.abs(ready - 0.8081) > 0.0002 || Math.abs(clear - 0.6471) > 0.0002) {
    throw new Error(`Laya decision diverged from the pinned golden fixture: ${JSON.stringify(answers)}`);
  }
  console.log(`Laya ONNX parity passed (ready=${ready}, none=${clear}).`);
  const shutdown = await request('shutdown');
  if (shutdown?.type !== 'shutdown_accepted') throw new Error('Sidecar did not acknowledge shutdown');
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.kill(); reject(new Error('Sidecar did not exit cleanly')); }, 2_000);
    child.once('exit', () => { clearTimeout(timer); resolve(); });
  });
  console.log('Sidecar shutdown passed.');
}

main().catch(async (error) => {
  fail(error);
  if (child.exitCode === null) {
    try { await request('shutdown', undefined, 1_000); } catch { child.kill(); }
  }
  process.exitCode = 1;
});
