/* eslint-disable @typescript-eslint/no-var-requires */
// Exercise independent profile windows and a private window in the packaged app.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const CDP = require('chrome-remote-interface');

const executable = process.argv[2] || defaultExecutable();
const host = '127.0.0.1';
const port = Number(process.env.OYVYO_PROFILE_WINDOWS_CDP_PORT || 19341);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-profile-windows-smoke-'));
const logs = [];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function withTimeout(promise, timeoutMs, label) {
  return Promise.race([
    promise,
    sleep(timeoutMs).then(() => { throw new Error(`Timed out waiting for ${label}.`); }),
  ]);
}
let app;
let server;
let sourceClient;
let targetClient;
let privateClient;
let privateTargetId;

function defaultExecutable() {
  if (process.platform === 'darwin') return path.resolve('release/mac-arm64/Oyvyo.app/Contents/MacOS/Oyvyo');
  if (process.platform === 'win32') return path.resolve('release/win-unpacked/Oyvyo.exe');
  return path.resolve('release/linux-unpacked/oyvyo');
}

async function evaluate(client, expression) {
  const { result, exceptionDetails } = await client.Runtime.evaluate({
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
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    if (app?.exitCode !== null && app?.exitCode !== undefined) {
      throw new Error(`Packaged app exited with ${app.exitCode} while waiting for ${label}.`);
    }
    await sleep(200);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ''}`);
}

async function findProfileClient(predicate, excludedTargets = new Set()) {
  const targets = await CDP.List({ host, port });
  for (const target of targets) {
    if (target.type !== 'page' || !/index\.html/.test(target.url) || excludedTargets.has(target.id)) continue;
    let candidate;
    try {
      candidate = await CDP({ host, port, target });
      const ready = await evaluate(candidate, "typeof window.electronBrowser?.getCurrentProfile === 'function'");
      if (!ready) {
        await candidate.close();
        continue;
      }
      const current = await evaluate(candidate, 'window.electronBrowser.getCurrentProfile().then(value => value)');
      if (predicate(current)) return { client: candidate, target };
      await candidate.close();
    } catch {
      await candidate?.close();
    }
  }
  return undefined;
}

async function waitForFixture(url) {
  return waitUntil('fixture page commit', async () => {
    const targets = await CDP.List({ host, port });
    return targets.find((target) => target.type === 'page' && target.url === url);
  });
}

async function stopApp() {
  if (!app || app.exitCode !== null) return;
  app.kill('SIGTERM');
  await Promise.race([new Promise((resolve) => app.once('exit', resolve)), sleep(5000)]);
  if (app.exitCode === null) app.kill('SIGKILL');
}

async function main() {
  if (!executable || !fs.existsSync(executable)) throw new Error(`Packaged app executable not found: ${executable || '(none)'}`);
  server = http.createServer((request, response) => {
    const downloadName = /^\/download\/([a-zA-Z0-9_.-]+)$/.exec(request.url || '')?.[1];
    if (downloadName) {
      response.writeHead(200, {
        'content-type': 'text/plain; charset=utf-8',
        'content-disposition': `attachment; filename="${downloadName}"`,
        'cache-control': 'no-store',
      });
      response.end(`isolated download: ${downloadName}`);
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end('<!doctype html><title>Oyvyo profile isolation fixture</title><main>local fixture</main>');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  const fixtureBase = `http://${host}:${server.address().port}`;
  const sourceUrl = `${fixtureBase}/source-${Date.now()}`;
  const targetUrl = `${fixtureBase}/target-${Date.now()}`;

  const env = { ...process.env };
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'OYVYO_AGENT_BIN', 'OYVYO_LLAMA_SERVER', 'OYVYO_ONNXRUNTIME']) delete env[key];
  app = spawn(path.resolve(executable), [
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
    `--remote-debugging-address=${host}`,
    '--no-first-run',
    '--no-default-browser-check',
  ], { cwd: os.tmpdir(), env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [app.stdout, app.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      logs.push(chunk);
      if (logs.join('').length > 20000) logs.splice(0, logs.length - 1);
    });
  }

  const sourceTarget = await waitUntil('initial browser window', async () => {
    const targets = await CDP.List({ host, port });
    return targets.find((target) => target.type === 'page' && /index\.html/.test(target.url));
  }, 45000);
  sourceClient = await CDP({ host, port, target: sourceTarget });
  const sourceProfile = await waitUntil('source profile API', async () => {
    const current = await evaluate(sourceClient, 'window.electronBrowser.getCurrentProfile().then(value => value)');
    return current?.success && current.profile ? current.profile : undefined;
  });

  const createdProfile = await evaluate(sourceClient,
    "window.electronBrowser.createProfile({ name: 'Isolation smoke profile' }).then(value => value)");
  if (!createdProfile?.success || !createdProfile.profile?.id) {
    throw new Error(`Could not create the smoke profile: ${JSON.stringify(createdProfile)}`);
  }
  const targetProfileId = createdProfile.profile.id;

  const sourceTab = await evaluate(sourceClient,
    `window.electronBrowser.createTab(${JSON.stringify(sourceUrl)}).then(value => value)`);
  if (!sourceTab?.success) throw new Error(`Could not create a source-profile fixture tab: ${JSON.stringify(sourceTab)}`);
  const sourceFixtureTarget = await waitForFixture(sourceUrl);
  const sourceFixtureClient = await CDP({ host, port, target: sourceFixtureTarget });
  await sourceFixtureClient.Network.enable();
  await sourceFixtureClient.Network.setCookie({
    url: fixtureBase,
    name: 'oyvyo-profile-isolation',
    value: 'source-only',
    httpOnly: true,
    sameSite: 'Lax',
  });
  await sourceFixtureClient.close();

  const switched = await evaluate(sourceClient,
    `window.electronBrowser.switchProfile(${JSON.stringify(targetProfileId)}).then(value => value)`);
  if (!switched?.success || !Number.isSafeInteger(switched.windowId)) {
    throw new Error(`Could not open the target profile window: ${JSON.stringify(switched)}`);
  }
  const targetResult = await waitUntil('target profile renderer', () =>
    findProfileClient((current) => current?.success && current.profile?.id === targetProfileId, new Set([sourceTarget.id]))
  );
  targetClient = targetResult.client;
  const reusedProfileWindow = await evaluate(sourceClient,
    `window.electronBrowser.switchProfile(${JSON.stringify(targetProfileId)}).then(value => value)`);
  if (!reusedProfileWindow?.success || reusedProfileWindow.windowId !== switched.windowId) {
    throw new Error(`Selecting an already-open profile created or returned another window: ${JSON.stringify(reusedProfileWindow)}`);
  }

  const sourceAfterSwitch = await evaluate(sourceClient,
    'window.electronBrowser.getCurrentProfile().then(value => value)');
  const sourceSnapshot = await evaluate(sourceClient,
    'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
  const targetSnapshot = await evaluate(targetClient,
    'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
  const sourceVisible = sourceSnapshot?.success && sourceSnapshot.snapshot?.windows
    .some((window) => window.tabs?.some((tab) => tab.url === sourceUrl));
  const targetCannotReadSource = targetSnapshot?.success && !targetSnapshot.snapshot?.windows
    .some((window) => window.tabs?.some((tab) => tab.url === sourceUrl));
  if (sourceAfterSwitch?.profile?.id !== sourceProfile.id || !sourceVisible || !targetCannotReadSource) {
    throw new Error(`Profile window isolation failed before navigation: ${JSON.stringify({
      sourceProfilePreserved: sourceAfterSwitch?.profile?.id === sourceProfile.id,
      sourceVisible,
      targetCannotReadSource,
    })}`);
  }

  const updatedTargetSettings = await evaluate(targetClient,
    "window.electronBrowser.updateBrowserSettings({ tabs: { lastTabPolicy: 'close-window', openLinksInBackground: true, cycleByRecentlyUsed: true, overflowBehavior: 'search', maxRecentlyClosed: 23 } }).then(value => value)");
  if (!updatedTargetSettings?.success) throw new Error('Could not save target-profile tab preferences.');
  const [sourcePreferences, targetPreferences] = await Promise.all([
    evaluate(sourceClient, 'window.electronBrowser.getTabPreferences().then(value => value)'),
    evaluate(targetClient, 'window.electronBrowser.getTabPreferences().then(value => value)'),
  ]);
  if (sourcePreferences?.preferences?.openLinksInBackground === true ||
      targetPreferences?.preferences?.openLinksInBackground !== true ||
      targetPreferences.preferences.maxRecentlyClosed !== 23) {
    throw new Error(`Tab preferences crossed profiles: ${JSON.stringify({ sourcePreferences, targetPreferences })}`);
  }
  const [sourcePolicySnapshot, targetPolicySnapshot] = await Promise.all([
    evaluate(sourceClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)'),
    evaluate(targetClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)'),
  ]);
  const sourcePolicyIsolated = sourcePolicySnapshot?.success && sourcePolicySnapshot.snapshot?.windows
    .every((window) => window.closingPolicy === 'new-tab');
  const targetPolicyApplied = targetPolicySnapshot?.success && targetPolicySnapshot.snapshot?.windows
    .every((window) => window.closingPolicy === 'close-window');
  if (!sourcePolicyIsolated || !targetPolicyApplied) {
    throw new Error(`Last-tab policy crossed profiles: ${JSON.stringify({ sourcePolicyIsolated, targetPolicyApplied })}`);
  }

  await Promise.all([
    evaluate(sourceClient, 'window.__profileIsolationEvents = []; window.electronBrowser.onTabsUpdated(data => window.__profileIsolationEvents.push(data)); true'),
    evaluate(targetClient, 'window.__profileIsolationEvents = []; window.electronBrowser.onTabsUpdated(data => window.__profileIsolationEvents.push(data)); true'),
  ]);

  const targetTab = await evaluate(targetClient,
    `window.electronBrowser.createTab(${JSON.stringify(targetUrl)}).then(value => value)`);
  if (!targetTab?.success) throw new Error(`Could not create a target-profile fixture tab: ${JSON.stringify(targetTab)}`);
  const targetFixtureTarget = await waitForFixture(targetUrl);
  const targetFixtureClient = await CDP({ host, port, target: targetFixtureTarget });
  await targetFixtureClient.Network.enable();
  const targetCookies = await targetFixtureClient.Network.getCookies({ urls: [fixtureBase] });
  await targetFixtureClient.close();
  if (targetCookies.cookies?.some((cookie) => cookie.name === 'oyvyo-profile-isolation')) {
    throw new Error('Target profile received a cookie created in the source profile.');
  }
  await waitUntil('target-window tab update', async () => evaluate(targetClient,
    `window.__profileIsolationEvents.some(event => event.tabs?.some(tab => tab.url === ${JSON.stringify(targetUrl)}))`));
  const sourceEvents = await evaluate(sourceClient, 'window.__profileIsolationEvents');
  if (sourceEvents?.some((event) => event.tabs?.some((tab) => tab.url === targetUrl))) {
    throw new Error('Source profile received the target profile tab event.');
  }
  const sourceAfterTargetNavigation = await evaluate(sourceClient,
    'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
  const targetAfterNavigation = await evaluate(targetClient,
    'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
  const targetVisible = targetAfterNavigation?.success && targetAfterNavigation.snapshot?.windows
    .some((window) => window.tabs?.some((tab) => tab.url === targetUrl));
  const sourceCannotReadTarget = sourceAfterTargetNavigation?.success && !sourceAfterTargetNavigation.snapshot?.windows
    .some((window) => window.tabs?.some((tab) => tab.url === targetUrl));
  if (!targetVisible || !sourceCannotReadTarget) {
    throw new Error(`Navigation state crossed profiles: ${JSON.stringify({ targetVisible, sourceCannotReadTarget })}`);
  }
  const sourceHistory = await waitUntil('source-profile history record', async () => {
    const value = await evaluate(sourceClient, 'window.electronBrowser.queryHistory({ limit: 100 }).then(value => value)');
    return value?.success && value.result?.items?.some((item) => item.url === sourceUrl) ? value : undefined;
  });
  const targetHistory = await waitUntil('target-profile history record', async () => {
    const value = await evaluate(targetClient, 'window.electronBrowser.queryHistory({ limit: 100 }).then(value => value)');
    return value?.success && value.result?.items?.some((item) => item.url === targetUrl) ? value : undefined;
  });
  const sourceHistoryHasSource = sourceHistory?.success && sourceHistory.result?.items?.some((item) => item.url === sourceUrl);
  const sourceHistoryHidesTarget = sourceHistory?.success && !sourceHistory.result?.items?.some((item) => item.url === targetUrl);
  const targetHistoryHasTarget = targetHistory?.success && targetHistory.result?.items?.some((item) => item.url === targetUrl);
  const targetHistoryHidesSource = targetHistory?.success && !targetHistory.result?.items?.some((item) => item.url === sourceUrl);
  if (!sourceHistoryHasSource || !sourceHistoryHidesTarget || !targetHistoryHasTarget || !targetHistoryHidesSource) {
    throw new Error(`History crossed profiles or missed fixture visits: ${JSON.stringify({
      sourceHistoryHasSource,
      sourceHistoryHidesTarget,
      targetHistoryHasTarget,
      targetHistoryHidesSource,
    })}`);
  }

  const openedPrivate = await evaluate(targetClient,
    'window.electronBrowser.openPrivateWindow().then(value => value)');
  if (!openedPrivate?.success) throw new Error(`Could not open a private window from the target profile: ${JSON.stringify(openedPrivate)}`);
  const privateResult = await waitUntil('private profile renderer', () =>
    findProfileClient((current) => current?.success && current.profile?.id === targetProfileId &&
      typeof current.profile.partition === 'string' && current.profile.partition.startsWith('private:'),
    new Set([sourceTarget.id, targetResult.target.id]))
  );
  privateClient = privateResult.client;
  privateTargetId = privateResult.target.id;
  const privateSnapshot = await evaluate(privateClient,
    'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
  const privateDoesNotReadPersistentTabs = privateSnapshot?.success && !privateSnapshot.snapshot?.windows
    .some((window) => window.partition === sourceProfile.partition || window.tabs?.some((tab) => tab.url === targetUrl));
  if (!privateDoesNotReadPersistentTabs) {
    throw new Error('Private window exposed tabs from the persistent target profile.');
  }
  const privateHistory = await evaluate(privateClient,
    'window.electronBrowser.queryHistory({ limit: 100 }).then(value => value)');
  if (!privateHistory?.success || privateHistory.result?.totalCount !== 0 || privateHistory.result?.items?.length !== 0) {
    throw new Error(`Private window exposed persistent history: ${JSON.stringify(privateHistory)}`);
  }

  const downloadsRoot = path.join(userData, 'downloads');
  const sourceDownloads = path.join(downloadsRoot, 'source-profile');
  const targetDownloads = path.join(downloadsRoot, 'target-profile');
  fs.mkdirSync(sourceDownloads, { recursive: true });
  fs.mkdirSync(targetDownloads, { recursive: true });
  for (const [client, directory] of [[sourceClient, sourceDownloads], [targetClient, targetDownloads]]) {
    const updated = await evaluate(client,
      `window.electronBrowser.updateBrowserSettings({ downloads: { downloadDirectory: ${JSON.stringify(directory)}, askEveryTime: false } }).then(value => value)`);
    if (!updated?.success || updated.settings?.downloads?.downloadDirectory !== directory) {
      throw new Error(`Could not configure isolated download destination ${directory}: ${JSON.stringify(updated)}`);
    }
  }
  await Promise.all([sourceClient, targetClient, privateClient].map((client) => evaluate(client,
    'window.__profileDownloadEvents = []; window.electronBrowser.onDownloadUpdated(event => window.__profileDownloadEvents.push({ filename: event.item.filename, state: event.item.state, partition: event.item.partition })); true')));

  const triggerDownload = async (target, filename) => {
    const client = await CDP({ host, port, target });
    try {
      const result = await evaluate(client,
        `(() => { const link = document.createElement('a'); link.href = ${JSON.stringify(`${fixtureBase}/download/${filename}`)}; link.download = ${JSON.stringify(filename)}; document.body.appendChild(link); link.click(); link.remove(); return true; })()`);
      if (result !== true) throw new Error(`Could not trigger fixture download ${filename}.`);
    } finally {
      await client.close();
    }
  };
  const waitForOwnedDownload = (client, filename) => waitUntil(`completed download ${filename}`, async () =>
    evaluate(client, `window.__profileDownloadEvents.some(event => event.filename === ${JSON.stringify(filename)} && event.state === 'completed')`)
  );

  const sourceDownloadName = `source-${Date.now()}.txt`;
  await triggerDownload(sourceFixtureTarget, sourceDownloadName);
  await waitForOwnedDownload(sourceClient, sourceDownloadName);
  await sleep(250);
  const [sourceDownloadEvents, targetDownloadEvents, privateDownloadEvents] = await Promise.all([
    evaluate(sourceClient, 'window.__profileDownloadEvents'),
    evaluate(targetClient, 'window.__profileDownloadEvents'),
    evaluate(privateClient, 'window.__profileDownloadEvents'),
  ]);
  if (!fs.existsSync(path.join(sourceDownloads, sourceDownloadName)) ||
      !sourceDownloadEvents?.some((event) => event.filename === sourceDownloadName) ||
      targetDownloadEvents?.some((event) => event.filename === sourceDownloadName) ||
      privateDownloadEvents?.some((event) => event.filename === sourceDownloadName)) {
    throw new Error('Source-profile download was missing or crossed into another profile/private window.');
  }

  const targetDownloadName = `target-${Date.now()}.txt`;
  await triggerDownload(targetFixtureTarget, targetDownloadName);
  await waitForOwnedDownload(targetClient, targetDownloadName);
  await sleep(250);
  const targetEventsAfterPersistentDownload = await evaluate(targetClient, 'window.__profileDownloadEvents');
  const privateEventsAfterPersistentDownload = await evaluate(privateClient, 'window.__profileDownloadEvents');
  if (!fs.existsSync(path.join(targetDownloads, targetDownloadName)) ||
      !targetEventsAfterPersistentDownload?.some((event) => event.filename === targetDownloadName) ||
      privateEventsAfterPersistentDownload?.some((event) => event.filename === targetDownloadName)) {
    throw new Error('Target-profile download was missing or crossed into its private window.');
  }
  const [sourceDownloadQuery, targetDownloadQuery] = await Promise.all([
    evaluate(sourceClient, 'window.electronBrowser.queryDownloads().then(value => value)'),
    evaluate(targetClient, 'window.electronBrowser.queryDownloads().then(value => value)'),
  ]);
  if (!sourceDownloadQuery?.success || !sourceDownloadQuery.result?.items?.some((item) => item.filename === sourceDownloadName) ||
      sourceDownloadQuery.result.items.some((item) => item.filename === targetDownloadName) ||
      !targetDownloadQuery?.success || !targetDownloadQuery.result?.items?.some((item) => item.filename === targetDownloadName) ||
      targetDownloadQuery.result.items.some((item) => item.filename === sourceDownloadName)) {
    throw new Error('Persistent profile download history was missing an owned item or exposed another profile item.');
  }

  const privateDownloadName = `private-${Date.now()}.txt`;
  const privateDownloadUrl = `${fixtureBase}/private-download-source-${Date.now()}`;
  const privateTab = await evaluate(privateClient,
    `window.electronBrowser.createTab(${JSON.stringify(privateDownloadUrl)}).then(value => value)`);
  if (!privateTab?.success) throw new Error(`Could not create private download fixture tab: ${JSON.stringify(privateTab)}`);
  const privateFixtureTarget = await waitForFixture(privateDownloadUrl);
  await triggerDownload(privateFixtureTarget, privateDownloadName);
  await waitForOwnedDownload(privateClient, privateDownloadName);
  await sleep(250);
  const targetEventsAfterPrivateDownload = await evaluate(targetClient, 'window.__profileDownloadEvents');
  const privateEventsAfterPrivateDownload = await evaluate(privateClient, 'window.__profileDownloadEvents');
  if (!fs.existsSync(path.join(targetDownloads, privateDownloadName)) ||
      !privateEventsAfterPrivateDownload?.some((event) => event.filename === privateDownloadName) ||
      targetEventsAfterPrivateDownload?.some((event) => event.filename === privateDownloadName)) {
    throw new Error('Private download was missing or crossed into the persistent profile window.');
  }
  const [targetQueryAfterPrivateDownload, privateDownloadQuery] = await Promise.all([
    evaluate(targetClient, 'window.electronBrowser.queryDownloads().then(value => value)'),
    evaluate(privateClient, 'window.electronBrowser.queryDownloads().then(value => value)'),
  ]);
  if (!targetQueryAfterPrivateDownload?.success ||
      targetQueryAfterPrivateDownload.result?.items?.some((item) => item.filename === privateDownloadName) ||
      !privateDownloadQuery?.success ||
      !privateDownloadQuery.result?.items?.some((item) => item.filename === privateDownloadName) ||
      privateDownloadQuery.result.items.some((item) => item.filename === targetDownloadName)) {
    throw new Error('Private download history was missing its own item or exposed persistent profile items.');
  }
  const clearPersistentHistory = await evaluate(targetClient,
    "window.electronBrowser.executeDownloadCommand('all', 'clear-history').then(value => value)");
  const privateQueryAfterPersistentClear = await evaluate(privateClient,
    'window.electronBrowser.queryDownloads().then(value => value)');
  if (!clearPersistentHistory?.success ||
      !privateQueryAfterPersistentClear?.success ||
      !privateQueryAfterPersistentClear.result?.items?.some((item) => item.filename === privateDownloadName)) {
    throw new Error('Clearing persistent download history altered private download history.');
  }

  const closePrivateWindow = await Promise.race([
    evaluate(privateClient, 'window.electronBrowser.closeWindow().then(value => value)')
      .catch(() => ({ transportClosed: true })),
    sleep(10000).then(() => null),
  ]);
  if (closePrivateWindow === null || closePrivateWindow?.success === false) {
    throw new Error(`Private window did not close cleanly: ${JSON.stringify(closePrivateWindow)}`);
  }
  // Release the CDP attachment before asserting target teardown. A remote
  // debugger client can keep a closed WebContents represented in the target
  // list while Electron finishes disposing its inspector target.
  try { await privateClient?.close(); } catch { /* the close request may already have detached it */ }
  privateClient = undefined;
  try {
    await waitUntil('private window target teardown', async () => {
    const targets = await withTimeout(CDP.List({ host, port }), 2000, 'CDP target list after private close');
    return targets.some((target) => target.id === privateTargetId) ? undefined : true;
    }, 10000);
  } catch (error) {
    const targets = await CDP.List({ host, port }).catch(() => []);
    const staleTarget = targets.find((target) => target.id === privateTargetId);
    if (staleTarget) {
      throw new Error(`${error.message}; stale private target: ${JSON.stringify({ type: staleTarget.type, url: staleTarget.url, title: staleTarget.title })}`);
    }
    throw error;
  }
  const persistentWindowsResponsive = await Promise.race([
    Promise.all([
      evaluate(sourceClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)'),
      evaluate(targetClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)'),
    ]).then(([source, target]) => source?.success === true && target?.success === true),
    sleep(5000).then(() => false),
  ]);
  if (!persistentWindowsResponsive) {
    throw new Error('A persistent profile window stopped responding after private-window teardown.');
  }

  console.log(JSON.stringify({
    status: 'passed',
    platform: process.platform,
    sourceProfilePreserved: true,
    profileWindowCreated: true,
    existingProfileWindowReused: true,
    sourceTabsHiddenFromTargetProfile: true,
    targetTabsHiddenFromSourceProfile: true,
    profileCookiesIsolated: true,
    profileHistoryIsolated: true,
    profileEventsScoped: true,
    tabPreferencesIsolated: true,
    profileClosingPoliciesIsolated: true,
    privateWindowDoesNotReadPersistentTabs: true,
    privateWindowDoesNotReadPersistentHistory: true,
    downloadsScopedByProfile: true,
    privateDownloadsScopedByPartition: true,
    privateWindowClosedWithoutBlockingPersistentWindows: true,
  }, null, 2));
}

main()
  .catch(async (error) => {
    console.error(`Packaged profile isolation smoke failed: ${error.stack || error}\nApp log tail:\n${logs.join('').slice(-12000)}`);
    const holdMs = Math.min(30000, Math.max(0, Number(process.env.OYVYO_SMOKE_FAILURE_HOLD_MS) || 0));
    if (holdMs > 0) {
      console.error(`Keeping failing app process ${app?.pid || '(unknown)'} alive for ${holdMs}ms for diagnostics.`);
      await sleep(holdMs);
    }
    process.exitCode = 1;
  })
  .finally(async () => {
    try { await privateClient?.close(); } catch { /* app may have exited */ }
    try { await targetClient?.close(); } catch { /* app may have exited */ }
    try { await sourceClient?.close(); } catch { /* app may have exited */ }
    await stopApp();
    if (server) await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch { /* Chromium may still hold files briefly */ }
  });
