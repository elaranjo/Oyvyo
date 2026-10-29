/* eslint-disable @typescript-eslint/no-var-requires */
// Installed-app proof for the private-window active-download close lifecycle.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const CDP = require('chrome-remote-interface');

const executable = process.argv[2];
const host = '127.0.0.1';
const port = Number(process.env.OYVYO_PROFILE_WINDOWS_CDP_PORT || 19371);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-private-lifecycle-smoke-'));
const downloads = path.join(userData, 'downloads');
const logs = [];
const heldResponses = new Map();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const progress = (stage, data = {}) => console.error(`[private-smoke] ${stage}${Object.keys(data).length ? ` ${JSON.stringify(data)}` : ''}`);
let app;
let server;
let mainClient;
let privateClient;
let sourceFixtureClient;

async function withTimeout(promise, ms, label) {
  return Promise.race([promise, sleep(ms).then(() => { throw new Error(`Timed out waiting for ${label}.`); })]);
}

async function evaluate(client, expression) {
  const { result, exceptionDetails } = await withTimeout(client.Runtime.evaluate({
    expression,
    awaitPromise: true,
    returnByValue: true,
  }), 15000, `renderer evaluation ${expression.slice(0, 70)}`);
  if (exceptionDetails) throw new Error(`Renderer evaluation failed: ${exceptionDetails.text || 'unknown error'}`);
  return result.value;
}

async function waitUntil(label, check, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) { lastError = error; }
    if (app?.exitCode !== null && app?.exitCode !== undefined) {
      throw new Error(`Packaged app exited ${app.exitCode} while waiting for ${label}.`);
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

async function listTargets() { return CDP.List({ host, port }); }

async function findProfileClient(predicate, excluded = new Set()) {
  for (const target of await listTargets()) {
    if (target.type !== 'page' || !/index\.html/.test(target.url) || excluded.has(target.id)) continue;
    let client;
    try {
      client = await CDP({ host, port, target });
      const ready = await evaluate(client, "typeof window.electronBrowser?.getCurrentProfile === 'function'");
      if (ready) {
        const current = await evaluate(client, 'window.electronBrowser.getCurrentProfile().then(value => value)');
        if (predicate(current)) return { client, target, current };
      }
    } catch { /* another target may be closing while CDP enumerates */ }
    try { await client?.close(); } catch { /* best effort */ }
  }
  return undefined;
}

async function waitForPage(url) {
  return waitUntil(`fixture page ${url}`, async () =>
    (await listTargets()).find((target) => target.type === 'page' && target.url === url));
}

async function waitForTargetGone(id, label) {
  await waitUntil(label, async () => !(await listTargets()).some((target) => target.id === id));
}

function launch() {
  const env = { ...process.env, OYVYO_BROWSER_SMOKE_DIAGNOSTICS: '1' };
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'OYVYO_AGENT_BIN', 'OYVYO_LLAMA_SERVER', 'OYVYO_ONNXRUNTIME']) delete env[key];
  const child = spawn(path.resolve(executable), [
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
    `--remote-debugging-address=${host}`,
    '--no-first-run',
    '--no-default-browser-check',
  ], { cwd: os.tmpdir(), env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => { logs.push(chunk); if (logs.join('').length > 30000) logs.splice(0, logs.length - 1); });
  }
  return child;
}

async function stopApp() {
  if (!app || app.exitCode !== null) return;
  app.kill('SIGTERM');
  await Promise.race([new Promise((resolve) => app.once('exit', resolve)), sleep(5000)]);
  if (app.exitCode === null) app.kill('SIGKILL');
}

async function closeWindow(client, label) {
  const response = await withTimeout(
    evaluate(client, 'window.electronBrowser.closeWindow().then(value => value)'),
    15000,
    `${label} close request`,
  );
  if (response?.success === false) throw new Error(`${label} close request was rejected.`);
}

async function main() {
  if (!executable || !fs.existsSync(executable)) throw new Error(`Packaged executable not found: ${executable || '(missing)'}`);
  fs.mkdirSync(downloads, { recursive: true });
  server = http.createServer((request, response) => {
    const heldName = /^\/held\/([a-zA-Z0-9_.-]+)$/.exec(request.url || '')?.[1];
    if (heldName) {
      response.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-disposition': `attachment; filename="${heldName}"`,
        'content-length': '65536',
        'cache-control': 'no-store',
      });
      heldResponses.set(heldName, response);
      // Make the DownloadItem enter `progressing` before the close prompt while
      // keeping the declared response incomplete until the native choice.
      response.write(Buffer.alloc(1024, 0x42));
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end('<!doctype html><title>Private lifecycle fixture</title><main>private lifecycle fixture</main>');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, host, resolve); });
  const origin = `http://${host}:${server.address().port}`;
  const privateName = `private-background-${Date.now()}.bin`;
  const canary = `discard-${Date.now()}`;
  const expectedChoice = process.env.OYVYO_PRIVATE_SMOKE_CHOICE || 'continue';
  if (!['continue', 'cancel'].includes(expectedChoice)) throw new Error(`Unknown private download choice: ${expectedChoice}`);

  app = launch();
  const firstMainTarget = await waitUntil('initial packaged main window', async () =>
    (await listTargets()).find((target) => target.type === 'page' && /index\.html/.test(target.url)), 45000);
  mainClient = await CDP({ host, port, target: firstMainTarget });
  const profile = await waitUntil('active profile IPC', async () => {
    const current = await evaluate(mainClient, 'window.electronBrowser.getCurrentProfile().then(value => value)');
    return current?.success && current.profile?.id ? current.profile : undefined;
  });
  progress('main-window-ready', { profileId: profile.id });

  const opened = await evaluate(mainClient, 'window.electronBrowser.openPrivateWindow().then(value => value)');
  if (!opened?.success) throw new Error(`Could not open private window: ${JSON.stringify(opened)}`);
  const privateResult = await waitUntil('private window renderer', () =>
    findProfileClient((current) => current?.success && current.profile?.id === profile.id &&
      current.profile.partition?.startsWith('private:'), new Set([firstMainTarget.id])));
  privateClient = privateResult.client;
  const originalPartition = privateResult.current.profile.partition;
  const privateUrl = `${origin}/seed-${Date.now()}`;
  const privateTab = await evaluate(privateClient,
    `window.electronBrowser.createTab(${JSON.stringify(privateUrl)}).then(value => value)`);
  if (!privateTab?.success) throw new Error('Could not create the private storage fixture tab.');
  const privateTarget = await waitForPage(privateUrl);
  sourceFixtureClient = await CDP({ host, port, target: privateTarget });
  const seeded = await evaluate(sourceFixtureClient,
    `(() => { localStorage.setItem('oyvyo-private-lifecycle', ${JSON.stringify(canary)}); document.cookie = ${JSON.stringify(`oyvyo-private-lifecycle=${canary}; SameSite=Lax`)}; return { local: localStorage.getItem('oyvyo-private-lifecycle'), cookie: document.cookie }; })()`);
  if (seeded?.local !== canary || !seeded.cookie.includes(canary)) throw new Error('Could not seed private session storage canaries.');
  await sourceFixtureClient.close();
  sourceFixtureClient = undefined;

  const settings = await evaluate(privateClient,
    `window.electronBrowser.updateBrowserSettings({ downloads: { downloadDirectory: ${JSON.stringify(downloads)}, askEveryTime: false } }).then(value => value)`);
  if (!settings?.success || settings.settings?.downloads?.downloadDirectory !== downloads) {
    throw new Error(`Could not configure private download destination: ${JSON.stringify(settings)}`);
  }
  await evaluate(privateClient,
    'window.__privateLifecycleEvents = []; window.electronBrowser.onDownloadUpdated(event => window.__privateLifecycleEvents.push({ filename: event.item.filename, state: event.item.state })); true');
  const downloadUrl = `${origin}/held/${privateName}`;
  const downloadSourceUrl = `${origin}/download-source-${Date.now()}`;
  const downloadTab = await evaluate(privateClient,
    `window.electronBrowser.createTab(${JSON.stringify(downloadSourceUrl)}).then(value => value)`);
  if (!downloadTab?.success) throw new Error('Could not create private download source tab.');
  const downloadSource = await waitForPage(downloadSourceUrl);
  const downloadSourceClient = await CDP({ host, port, target: downloadSource });
  await evaluate(downloadSourceClient,
    `(() => { const link = document.createElement('a'); link.href = ${JSON.stringify(downloadUrl)}; link.download = ${JSON.stringify(privateName)}; document.body.appendChild(link); link.click(); link.remove(); return true; })()`);
  await downloadSourceClient.close();
  await waitUntil('held download response available', () => heldResponses.has(privateName), 10000);
  const activeEvents = await evaluate(privateClient, 'window.__privateLifecycleEvents');
  const activeItem = await waitUntil('active private download query record', async () => {
    const query = await evaluate(privateClient, 'window.electronBrowser.queryDownloads().then(value => value)');
    return query?.result?.items?.find((item) => item.filename === privateName && item.state === 'progressing');
  }, 15000).catch(async () => {
    const query = await evaluate(privateClient, 'window.electronBrowser.queryDownloads().then(value => value)');
    throw new Error(`Held private response did not produce an active private download: ${JSON.stringify({ activeEvents, query })}`);
  });
  if (!activeItem) {
    throw new Error(`Private download did not enter progressing state: ${JSON.stringify(activeEvents)}`);
  }
  progress('active-download-confirmed', { privatePartition: originalPartition, observedState: activeItem.state });

  await closeWindow(privateClient, 'private window');
  progress('native-choice-prompt-open');
  // The native dialog is visible now. The operator chooses “Continuar em segundo plano”;
  // the held response remains pending until after that choice is accepted.
  const nativeChoice = await waitUntil('native download close choice', () => {
    const tail = logs.join('').split('[PrivateWindow] download close choice').at(-1);
    if (tail === logs.join('')) return undefined;
    if (/continue/i.test(tail.slice(0, 240))) return 'continue';
    if (/cancel/i.test(tail.slice(0, 240))) return 'cancel';
    return undefined;
  }, 120000);
  if (nativeChoice !== expectedChoice) throw new Error(`Private download choice was ${nativeChoice}; expected ${expectedChoice}.`);
  const response = heldResponses.get(privateName);
  if (!response) throw new Error('Held download response disappeared before the native choice was handled.');
  if (expectedChoice === 'continue') {
    if (response.destroyed) throw new Error('Held download response closed despite choosing background continuation.');
    response.end(Buffer.alloc(65536 - 1024, 0x42));
    await waitUntil('background private download file completion', () => {
      const filePath = path.join(downloads, privateName);
      return fs.existsSync(filePath) && fs.statSync(filePath).size === 65536;
    }, 30000);
    progress('background-download-completed', { bytes: fs.statSync(path.join(downloads, privateName)).size });
  } else {
    await waitUntil('cancelled private download response drain', () => response.destroyed || response.writableEnded, 15000);
    const residue = fs.readdirSync(downloads).filter((name) => name.includes(privateName));
    if (residue.length) throw new Error(`Cancelled private download left file residue: ${JSON.stringify(residue)}`);
    progress('private-download-cancelled-and-drained');
  }
  heldResponses.delete(privateName);

  try { await privateClient.close(); } catch { /* the native close may detach the renderer */ }
  privateClient = undefined;
  await waitForTargetGone(privateResult.target.id, 'private shell target teardown');
  const mainAfterPrivateClose = await evaluate(mainClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
  if (!mainAfterPrivateClose?.success) throw new Error('Persistent window stopped responding after private close.');
  const persistentDownloadHistory = await evaluate(mainClient, 'window.electronBrowser.queryDownloads().then(value => value)');
  if (!persistentDownloadHistory?.success || persistentDownloadHistory.result?.items?.some((item) => item.filename === privateName)) {
    throw new Error('Private download appeared in persistent download history.');
  }
  progress('private-window-closed-and-main-responsive');

  await closeWindow(mainClient, 'last persistent window');
  try { await mainClient.close(); } catch { /* expected after native close */ }
  mainClient = undefined;
  await withTimeout(new Promise((resolve, reject) => {
    if (app.exitCode !== null) return app.exitCode === 0 ? resolve() : reject(new Error(`App exited ${app.exitCode}.`));
    app.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`App exited ${code}.`)));
  }), 20000, 'clean app shutdown');
  app = null;
  progress('first-run-clean-shutdown');

  app = launch();
  const restartedTarget = await waitUntil('main window after restart', async () =>
    (await listTargets()).find((target) => target.type === 'page' && /index\.html/.test(target.url)), 45000);
  mainClient = await CDP({ host, port, target: restartedTarget });
  const restoredProfile = await waitUntil('profile after restart', async () => {
    const current = await evaluate(mainClient, 'window.electronBrowser.getCurrentProfile().then(value => value)');
    return current?.success && current.profile?.id === profile.id ? current.profile : undefined;
  });
  const reopened = await evaluate(mainClient, 'window.electronBrowser.openPrivateWindow().then(value => value)');
  if (!reopened?.success) throw new Error(`Could not open a fresh private session after restart: ${JSON.stringify(reopened)}`);
  const freshPrivate = await waitUntil('fresh private window after restart', () =>
    findProfileClient((current) => current?.success && current.profile?.id === profile.id &&
      current.profile.partition?.startsWith('private:'), new Set([restartedTarget.id])));
  privateClient = freshPrivate.client;
  const freshPartition = freshPrivate.current.profile.partition;
  if (freshPartition === originalPartition) throw new Error('Private partition identifier was reused after restart.');
  const checkUrl = `${origin}/check-${Date.now()}`;
  const checkTab = await evaluate(privateClient,
    `window.electronBrowser.createTab(${JSON.stringify(checkUrl)}).then(value => value)`);
  if (!checkTab?.success) throw new Error('Could not create post-restart private storage check tab.');
  const checkTarget = await waitForPage(checkUrl);
  const checkClient = await CDP({ host, port, target: checkTarget });
  const storedAfterRestart = await evaluate(checkClient,
    `({ local: localStorage.getItem('oyvyo-private-lifecycle'), cookie: document.cookie })`);
  await checkClient.close();
  const freshHistory = await evaluate(privateClient, 'window.electronBrowser.queryDownloads().then(value => value)');
  const persistentHistoryAfterRestart = await evaluate(mainClient, 'window.electronBrowser.queryDownloads().then(value => value)');
  if (storedAfterRestart?.local !== null || storedAfterRestart?.cookie?.includes(canary) ||
      !freshHistory?.success || freshHistory.result?.items?.some((item) => item.filename === privateName) ||
      !persistentHistoryAfterRestart?.success || persistentHistoryAfterRestart.result?.items?.some((item) => item.filename === privateName)) {
    throw new Error(`Private data survived restart: ${JSON.stringify({ storedAfterRestart, freshHistory, persistentHistoryAfterRestart })}`);
  }
  progress('cleanup-verified-after-restart', { oldPartition: originalPartition, freshPartition });
  await closeWindow(privateClient, 'fresh private window');
  try { await privateClient.close(); } catch { /* expected after close */ }
  privateClient = undefined;
  await waitForTargetGone(freshPrivate.target.id, 'fresh private target teardown');
  await closeWindow(mainClient, 'restarted persistent window');
  try { await mainClient.close(); } catch { /* expected after close */ }
  mainClient = undefined;
  await withTimeout(new Promise((resolve) => app.once('exit', resolve)), 20000, 'final app shutdown');
  app = null;
  console.log(JSON.stringify({
    status: 'passed',
    platform: process.platform,
    nativeDownloadCloseChoice: expectedChoice,
    activePrivateDownloadContinuedInBackground: expectedChoice === 'continue',
    downloadedBytes: expectedChoice === 'continue' ? 65536 : 0,
    privateWindowClosedWithoutBlockingPersistentWindow: true,
    privatePartitionChangedAfterRestart: true,
    cookiesAndLocalStorageClearedAfterRestart: true,
    privateDownloadHistoryAbsentFromPersistentProfile: true,
    profileRestoredAfterRestart: restoredProfile.id === profile.id,
  }, null, 2));
}

main().catch(async (error) => {
  console.error(`Packaged private lifecycle smoke failed: ${error.stack || error}\nApp log tail:\n${logs.join('').slice(-12000)}`);
  process.exitCode = 1;
}).finally(async () => {
  try { await sourceFixtureClient?.close(); } catch { /* best effort */ }
  try { await privateClient?.close(); } catch { /* best effort */ }
  try { await mainClient?.close(); } catch { /* best effort */ }
  await stopApp();
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
  try { fs.rmSync(userData, { recursive: true, force: true }); } catch { /* Chromium may still release profile files */ }
});
