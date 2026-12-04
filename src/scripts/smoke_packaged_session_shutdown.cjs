/* eslint-disable @typescript-eslint/no-var-requires */
// Installed-app proof for clean shutdown, single finalization and session restore.
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const CDP = require('chrome-remote-interface');
const { rendererProbeExpression } = require('./profile_continuity_probe.cjs');

const executable = process.argv[2];
const host = '127.0.0.1';
const port = Number(process.env.OYVYO_SESSION_SHUTDOWN_CDP_PORT || 19413);
const suppliedUserData = process.env.OYVYO_SESSION_SMOKE_USER_DATA_DIR;
const userData = suppliedUserData
  ? path.resolve(suppliedUserData)
  : fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-session-shutdown-smoke-'));
if (suppliedUserData) fs.mkdirSync(userData, { recursive: true });
const logs = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let app;
let server;
let client;
let smokeSucceeded = false;
let seededFromEarlierPackage = false;

function launch() {
  const env = { ...process.env, OYVYO_BROWSER_SMOKE_DIAGNOSTICS: '1' };
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'OYVYO_AGENT_BIN', 'OYVYO_LLAMA_SERVER', 'OYVYO_ONNXRUNTIME']) delete env[key];
  const child = spawn(path.resolve(executable), [
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
    `--remote-debugging-address=${host}`,
    '--no-first-run',
    '--no-default-browser-check',
  ], { cwd: userData, env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => logs.push(chunk));
  }
  return child;
}

async function targets() { return CDP.List({ host, port }); }

async function evaluate(targetClient, expression) {
  const { result, exceptionDetails } = await targetClient.Runtime.evaluate({
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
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
      throw new Error(`App exited ${app.exitCode} while waiting for ${label}.`);
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

async function findMainTarget(excluded = new Set()) {
  for (const target of await targets()) {
    if (target.type !== 'page' || !/index\.html/.test(target.url) || excluded.has(target.id)) continue;
    let candidate;
    try {
      candidate = await CDP({ host, port, target });
      if (await evaluate(candidate, "typeof window.electronBrowser?.getCurrentProfile === 'function'")) {
        return { target, client: candidate };
      }
    } catch { /* skip targets which are navigating or closing */ }
    try { await candidate?.close(); } catch { /* best effort */ }
  }
  return undefined;
}

async function waitForFixture(url) {
  return waitUntil(`fixture target ${url}`, async () =>
    (await targets()).find((target) => target.type === 'page' && target.url === url));
}

async function closeClientWindow(targetClient) {
  const result = await Promise.race([
    evaluate(targetClient, 'window.electronBrowser.closeWindow().then(value => value)')
      .catch(() => ({ transportClosed: true })),
    sleep(15000).then(() => null),
  ]);
  assert.notEqual(result, null, 'window close request timed out');
  assert.notEqual(result?.success, false, 'window close request was rejected');
}

async function waitForAppExit(child, label) {
  const code = await Promise.race([
    child.exitCode !== null ? Promise.resolve(child.exitCode) : new Promise((resolve) => child.once('exit', resolve)),
    sleep(20000).then(() => { throw new Error(`${label} did not exit after the last window closed.`); }),
  ]);
  assert.equal(code, 0, `${label} exited unsuccessfully`);
}

async function countSessionEndEvents() {
  const logDir = path.join(userData, 'logs');
  const names = fs.existsSync(logDir) ? fs.readdirSync(logDir).filter((name) => /^session-.*\.json$/.test(name)) : [];
  const entries = names.flatMap((name) => fs.readFileSync(path.join(logDir, name), 'utf8')
    .split('\n').filter(Boolean).map((line) => JSON.parse(line)));
  return entries.filter((entry) => entry.event === 'session-end').length;
}

async function main() {
  assert.ok(executable && fs.existsSync(executable), `Packaged executable not found: ${executable || '(missing)'}`);
  const fixturePort = Number(process.env.OYVYO_SESSION_SMOKE_FIXTURE_PORT || 0);
  assert.ok(Number.isSafeInteger(fixturePort) && fixturePort >= 0 && fixturePort <= 65535, 'Invalid session fixture port');
  server = http.createServer((_request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end('<!doctype html><title>Clean shutdown restore fixture</title><main>shutdown fixture</main>');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(fixturePort, host, resolve); });
  const fixtureUrl = `http://${host}:${server.address().port}/complete-agent-architecture-session`;
  const bookmarkTitle = 'Oyvyo installation continuity fixture';

  app = launch();
  const first = await waitUntil('first packaged window', () => findMainTarget(), 45000);
  client = first.client;
  const profileResult = await waitUntil('profile context', async () => {
    const result = await evaluate(client, 'window.electronBrowser.getCurrentProfile().then(value => value)');
    return result?.success && result.profile?.id ? result : undefined;
  });
  const profileId = profileResult.profile.id;
  const sessionEndEventsBefore = await countSessionEndEvents();
  const startupSettings = await evaluate(client,
    "window.electronBrowser.updateBrowserSettings({ startup: { mode: 'restore' } }).then(value => value)");
  assert.equal(startupSettings?.success, true, 'could not enable session restore for the next launch');
  const initialTabs = await evaluate(client, 'window.electronBrowser.getTabList().then(value => value)');
  const alreadyRestored = initialTabs?.tabs?.find((tab) => tab.url === fixtureUrl);
  if (alreadyRestored) {
    assert.equal(alreadyRestored.isPinned, true, 'session marker tab lost its pinned state during version change');
    seededFromEarlierPackage = true;
  } else {
    const opened = await evaluate(client,
      `window.electronBrowser.createTab(${JSON.stringify(fixtureUrl)}, { pinned: true, activation: 'foreground' }).then(value => value)`);
    assert.equal(opened?.success, true, 'could not create the pinned shutdown restore tab');
  }
  const bookmarkPreserved = await evaluate(client,
    rendererProbeExpression(fixtureUrl, bookmarkTitle, seededFromEarlierPackage));
  assert.equal(bookmarkPreserved, true, 'normal-profile bookmark was missing or changed after a package transition');
  const fixtureTarget = await waitForFixture(fixtureUrl);
  const fixtureClient = await CDP({ host, port, target: fixtureTarget });
  assert.equal(await evaluate(fixtureClient, 'document.title'), 'Clean shutdown restore fixture');
  await fixtureClient.close();

  await closeClientWindow(client);
  try { await client.close(); } catch { /* CDP may detach as the window exits */ }
  client = undefined;
  await waitForAppExit(app, 'first packaged process');
  app = null;

  const snapshotPath = path.join(userData, 'profiles', profileId, 'browser-session.json');
  const envelope = JSON.parse(fs.readFileSync(snapshotPath, 'utf8'));
  const snapshot = envelope.data;
  assert.equal(snapshot.profileId, profileId, 'snapshot has the wrong profile owner');
  assert.equal(snapshot.cleanExit, true, 'snapshot was not committed with a clean-exit marker');
  const savedWindow = snapshot.windows.find((window) => window.tabs.some((tab) => tab.url === fixtureUrl));
  assert.ok(savedWindow, 'shutdown snapshot omitted the fixture tab');
  assert.equal(savedWindow.tabs[savedWindow.activeTabIndex].url, fixtureUrl, 'shutdown snapshot lost the selected tab');
  assert.equal(await countSessionEndEvents(), sessionEndEventsBefore + 1, 'shutdown operation was not finalized exactly once');

  app = launch();
  const restarted = await waitUntil('window after clean restart', async () => {
    const found = await findMainTarget(new Set([first.target.id]));
    return found || findMainTarget();
  }, 45000);
  client = restarted.client;
  const restartedProfile = await evaluate(client,
    'window.electronBrowser.getCurrentProfile().then(value => value)');
  assert.equal(restartedProfile?.profile?.id, profileId, 'restart opened a different profile');
  const restored = await waitUntil('restored tab in domain snapshot', async () => {
    const result = await evaluate(client, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
    const hasFixture = result?.snapshot?.windows?.some((window) =>
      window.tabs?.some((tab) => tab.url === fixtureUrl && tab.pinned === true));
    return hasFixture ? result : undefined;
  });
  assert.equal(restored.success, true, 'restart did not expose the restored fixture tab');
  const restoredWindow = restored.snapshot.windows.find((window) => window.tabs.some((tab) => tab.url === fixtureUrl));
  const restoredActiveTab = restoredWindow.tabs.find((tab) => tab.id === restoredWindow.activeTabId);
  assert.equal(restoredActiveTab?.url, fixtureUrl, 'restart did not restore the previously selected tab');
  assert.equal(restoredActiveTab?.pinned, true, 'restart did not restore the pinned state');
  const restoredBookmark = await evaluate(client,
    `window.electronBrowser.findBookmarkByUrl(${JSON.stringify(fixtureUrl)}).then(value => value)`);
  assert.equal(restoredBookmark?.success, true, 'bookmark lookup failed after package restart');
  assert.equal(restoredBookmark?.isBookmarked, true, 'normal-profile bookmark was lost across package restart');
  assert.equal(restoredBookmark?.bookmark?.title, bookmarkTitle, 'normal-profile bookmark metadata changed across package restart');

  console.log(JSON.stringify({
    status: 'passed',
    cleanExit: snapshot.cleanExit,
    sessionEndEvents: sessionEndEventsBefore + 1,
    seededFromEarlierPackage,
    restoredPinnedTab: true,
    restoredBookmark: true,
  }, null, 2));

  await closeClientWindow(client);
  try { await client.close(); } catch { /* expected on close */ }
  client = undefined;
  await waitForAppExit(app, 'restarted packaged process');
  app = null;
  smokeSucceeded = true;
}

main().catch(async (error) => {
  console.error(error?.stack || error);
  if (logs.length) console.error(`[packaged-shutdown-smoke] app output:\n${logs.join('').slice(-12000)}`);
  if (client) try { await client.close(); } catch { /* best effort */ }
  if (app && app.exitCode === null) {
    app.kill('SIGTERM');
    await Promise.race([new Promise((resolve) => app.once('exit', resolve)), sleep(5000)]);
    if (app.exitCode === null) app.kill('SIGKILL');
  }
  process.exitCode = 1;
}).finally(async () => {
  await new Promise((resolve) => server?.close(resolve));
  if (app?.exitCode === null) app.kill('SIGKILL');
  if (!suppliedUserData && process.env.OYVYO_KEEP_SMOKE_DATA !== '1' && smokeSucceeded) {
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch { /* keep temp evidence if cleanup fails */ }
  } else {
    console.error(`[packaged-shutdown-smoke] retained user data: ${userData}`);
  }
});
