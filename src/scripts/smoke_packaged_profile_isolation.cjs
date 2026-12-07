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
const fixtureRequestCounts = new Map();
const mediaLifecycleSignals = [];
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
const heldDownloadResponses = new Map();
const progress = (stage, detail = {}) => {
  if (process.env.OYVYO_PROFILE_SMOKE_PROGRESS === '1') {
    console.error(`[profile-smoke] ${stage}${Object.keys(detail).length ? ` ${JSON.stringify(detail)}` : ''}`);
  }
};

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

function launchApp(executable, userData, port) {
  const env = { ...process.env, OYVYO_BROWSER_SMOKE_DIAGNOSTICS: '1' };
  if (env.OYVYO_PROFILE_SMOKE_DIRTY_CLOSE === '1') {
    env.OYVYO_BROWSER_SMOKE_BEFOREUNLOAD_CHOICES = 'close,stay';
  }
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'OYVYO_AGENT_BIN', 'OYVYO_LLAMA_SERVER', 'OYVYO_ONNXRUNTIME']) delete env[key];
  const child = spawn(path.resolve(executable), [
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
    `--remote-debugging-address=${host}`,
    '--use-fake-device-for-media-stream',
    '--no-first-run',
    '--no-default-browser-check',
  ], { cwd: os.tmpdir(), env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      logs.push(chunk);
      if (logs.join('').length > 20000) logs.splice(0, logs.length - 1);
    });
  }
  return child;
}

async function main() {
  if (!executable || !fs.existsSync(executable)) throw new Error(`Packaged app executable not found: ${executable || '(none)'}`);
  server = http.createServer((request, response) => {
    if (request.url === '/_smoke/media-lifecycle' && request.method === 'POST') {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        try {
          mediaLifecycleSignals.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          response.writeHead(204);
        } catch {
          response.writeHead(400);
        }
        response.end();
      });
      return;
    }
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
    const heldName = /^\/held-download\/([a-zA-Z0-9_.-]+)$/.exec(request.url || '')?.[1];
    if (heldName) {
      response.writeHead(200, {
        'content-type': 'application/octet-stream',
        'content-disposition': `attachment; filename="${heldName}"`,
        'content-length': '65536',
        'cache-control': 'no-store',
      });
      // Send an initial chunk so Chromium reports the held download as progressing.
      response.write(Buffer.alloc(1024, 0x41));
      heldDownloadResponses.set(heldName, response);
      return;
    }
    if (/^\/dirty-[a-zA-Z0-9_.-]+$/.test(request.url || '')) {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      response.end('<!doctype html><title>Dirty close fixture</title><input id="unsaved" value="saved" style="position:fixed;top:10px;left:10px"><script>window.__dirty = false; document.querySelector("#unsaved").addEventListener("input", () => { window.__dirty = true; }); window.addEventListener("beforeunload", event => { if (!window.__dirty) return; event.preventDefault(); event.returnValue = "Unsaved changes"; });</script>');
      return;
    }
    const fixtureKey = request.url || '/';
    const fixtureRequestCount = (fixtureRequestCounts.get(fixtureKey) || 0) + 1;
    fixtureRequestCounts.set(fixtureKey, fixtureRequestCount);
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(`<!doctype html><title>Oyvyo profile isolation fixture</title><main>local fixture</main><script>window.__fixtureRequestCount=${fixtureRequestCount}</script>`);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  const fixtureBase = `http://${host}:${server.address().port}`;
  const sourcePathCanary = `source-${Date.now()}`;
  const sourceQueryCanary = `source-log-canary-${Date.now()}`;
  const sourceUrl = `${fixtureBase}/${sourcePathCanary}?token=${sourceQueryCanary}`;
  const sourceHistoryUrl = `${fixtureBase}/${sourcePathCanary}`;
  const targetUrl = `${fixtureBase}/target-${Date.now()}`;
  const sourceNavigationA = `${fixtureBase}/navigation-source-a-${Date.now()}`;
  const sourceNavigationB = `${fixtureBase}/navigation-source-b-${Date.now()}`;
  const targetNavigationA = `${fixtureBase}/navigation-target-a-${Date.now()}`;
  const targetNavigationB = `${fixtureBase}/navigation-target-b-${Date.now()}`;

  app = launchApp(executable, userData, port);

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

  const navigateOwnedTab = async (client, url, label) => {
    const result = await evaluate(client, `window.electronBrowser.navigate(${JSON.stringify(url)}).then(value => value)`);
    if (!result?.success) throw new Error(`Could not navigate the ${label} window fixture: ${JSON.stringify(result)}`);
    await waitUntil(`${label} window navigation`, async () => {
      const current = await evaluate(client, 'window.electronBrowser.getURL().then(value => value)');
      return current?.url === url;
    });
  };
  await navigateOwnedTab(sourceClient, sourceNavigationA, 'source');
  await navigateOwnedTab(sourceClient, sourceNavigationB, 'source');
  await navigateOwnedTab(targetClient, targetNavigationA, 'target');
  await navigateOwnedTab(targetClient, targetNavigationB, 'target');

  // Keep the target window globally focused while issuing every navigation
  // command through the source window's renderer. The target tab must not move.
  await targetClient.Page.bringToFront();
  const targetNavigationBefore = await evaluate(targetClient,
    'window.electronBrowser.getNavigationState().then(value => value)');
  const sourceBack = await evaluate(sourceClient, 'window.electronBrowser.goBack().then(value => value)');
  if (!sourceBack?.success) throw new Error(`Source-window back navigation failed: ${JSON.stringify(sourceBack)}`);
  await waitUntil('source window back navigation', async () =>
    (await evaluate(sourceClient, 'window.electronBrowser.getURL().then(value => value)'))?.url === sourceNavigationA);
  const sourceForward = await evaluate(sourceClient, 'window.electronBrowser.goForward().then(value => value)');
  if (!sourceForward?.success) throw new Error(`Source-window forward navigation failed: ${JSON.stringify(sourceForward)}`);
  await waitUntil('source window forward navigation', async () =>
    (await evaluate(sourceClient, 'window.electronBrowser.getURL().then(value => value)'))?.url === sourceNavigationB);
  const sourceNavigationState = await evaluate(sourceClient,
    'window.electronBrowser.getNavigationState().then(value => value)');
  const sourceIndexA = sourceNavigationState?.state?.activeIndex - 1;
  if (!Number.isSafeInteger(sourceIndexA) || sourceIndexA < 0) {
    throw new Error(`Source window did not expose a usable Electron history index: ${JSON.stringify(sourceNavigationState)}`);
  }
  const sourceIndexNavigation = await evaluate(sourceClient,
    `window.electronBrowser.goToHistoryIndex(${sourceIndexA}).then(value => value)`);
  if (!sourceIndexNavigation?.success) throw new Error(`Source-window indexed navigation failed: ${JSON.stringify(sourceIndexNavigation)}`);
  await waitUntil('source window indexed navigation', async () =>
    (await evaluate(sourceClient, 'window.electronBrowser.getURL().then(value => value)'))?.url === sourceNavigationA);
  const sourceNavigationAfterIndex = await evaluate(sourceClient,
    'window.electronBrowser.getNavigationState().then(value => value)');
  if (sourceNavigationAfterIndex?.state?.activeIndex !== sourceIndexA) {
    throw new Error(`Source-window history index was not selected: ${JSON.stringify(sourceNavigationAfterIndex)}`);
  }
  const sourceReloadCountBefore = fixtureRequestCounts.get(new URL(sourceNavigationA).pathname) || 0;
  const sourceReload = await evaluate(sourceClient, 'window.electronBrowser.reload().then(value => value)');
  if (!sourceReload?.success) throw new Error(`Source-window reload failed: ${JSON.stringify(sourceReload)}`);
  await waitUntil('source window reload request', async () =>
    (fixtureRequestCounts.get(new URL(sourceNavigationA).pathname) || 0) > sourceReloadCountBefore);
  const [sourceNavigationAfterMatrix, targetNavigationAfterMatrix] = await Promise.all([
    evaluate(sourceClient, 'window.electronBrowser.getURL().then(value => value)'),
    evaluate(targetClient, 'window.electronBrowser.getNavigationState().then(value => value)'),
  ]);
  const targetUrlAfterMatrix = await evaluate(targetClient, 'window.electronBrowser.getURL().then(value => value)');
  if (sourceNavigationAfterMatrix?.url !== sourceNavigationA
    || targetUrlAfterMatrix?.url !== targetNavigationB
    || JSON.stringify(targetNavigationAfterMatrix?.state) !== JSON.stringify(targetNavigationBefore?.state)) {
    throw new Error(`A source-window navigation command affected the wrong window: ${JSON.stringify({
      sourceUrl: sourceNavigationAfterMatrix?.url,
      expectedSourceUrl: sourceNavigationA,
      targetUrl: targetUrlAfterMatrix?.url,
      expectedTargetUrl: targetNavigationB,
      targetStateUnchanged: JSON.stringify(targetNavigationAfterMatrix?.state) === JSON.stringify(targetNavigationBefore?.state),
    })}`);
  }
  progress('cross-window-navigation-matrix', {
    sourceWindowCommands: ['back', 'forward', 'history-index', 'reload'],
    targetWindowWasForeground: true,
    targetWindowStateUnchanged: true,
    reloadRequestCount: fixtureRequestCounts.get(new URL(sourceNavigationA).pathname),
  });
  await navigateOwnedTab(sourceClient, sourceUrl, 'source reset');
  await navigateOwnedTab(targetClient, targetUrl, 'target reset');

  const pdfOutputPath = process.env.OYVYO_PROFILE_SMOKE_PRINT_PDF_PATH
    ? path.resolve(process.env.OYVYO_PROFILE_SMOKE_PRINT_PDF_PATH)
    : undefined;
  if (pdfOutputPath) {
    fs.rmSync(pdfOutputPath, { force: true });
    const activatedFixture = await evaluate(sourceClient,
      `window.electronBrowser.switchTab(${JSON.stringify(sourceTab.tabId)}).then(value => value)`);
    if (!activatedFixture?.success) throw new Error('Could not activate the source fixture tab for packaged print-to-PDF.');
    const activeFixtureSnapshot = await evaluate(sourceClient,
      'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
    const sourceFixtureIsActive = activeFixtureSnapshot?.success && activeFixtureSnapshot.snapshot?.windows
      .some((window) => window.tabs?.some((tab) => tab.id === sourceTab.tabId && tab.active));
    if (!sourceFixtureIsActive) throw new Error('The source fixture tab was not active before packaged print-to-PDF.');
    const requestedPdf = await evaluate(sourceClient,
      "window.__packagedPdfResult = undefined; window.electronBrowser.printToPdf().then(result => { window.__packagedPdfResult = result; }).catch(error => { window.__packagedPdfResult = { status: 'error', error: error.message }; }); true");
    if (requestedPdf !== true) throw new Error('Could not request packaged print-to-PDF.');
    const pdfResult = await waitUntil('packaged print-to-PDF result', async () => {
      const result = await evaluate(sourceClient, 'window.__packagedPdfResult');
      return result !== undefined ? result : undefined;
    }, 120000);
    if (pdfResult?.status !== 'success') {
      throw new Error(`Packaged print-to-PDF did not save its native-dialog selection: ${JSON.stringify(pdfResult)}`);
    }
    const selectedPdfPath = pdfResult.data?.filePath;
    if (selectedPdfPath && path.resolve(selectedPdfPath) !== pdfOutputPath && fs.existsSync(selectedPdfPath)) {
      fs.renameSync(selectedPdfPath, pdfOutputPath);
    }
    if (!fs.existsSync(pdfOutputPath)) {
      throw new Error(`Packaged print-to-PDF output was not found at the smoke path: ${pdfOutputPath}`);
    }
    const pdfBytes = fs.readFileSync(pdfOutputPath);
    if (!pdfBytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) {
      throw new Error('Packaged print-to-PDF output does not have a PDF header.');
    }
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
    return value?.success && value.result?.items?.some((item) => item.url === sourceHistoryUrl) ? value : undefined;
  });
  const targetHistory = await waitUntil('target-profile history record', async () => {
    const value = await evaluate(targetClient, 'window.electronBrowser.queryHistory({ limit: 100 }).then(value => value)');
    return value?.success && value.result?.items?.some((item) => item.url === targetUrl) ? value : undefined;
  });
  const sourceHistoryHasSource = sourceHistory?.success && sourceHistory.result?.items?.some((item) => item.url === sourceHistoryUrl);
  const sourceHistoryHidesTarget = sourceHistory?.success && !sourceHistory.result?.items?.some((item) => item.url === targetUrl);
  const targetHistoryHasTarget = targetHistory?.success && targetHistory.result?.items?.some((item) => item.url === targetUrl);
  const targetHistoryHidesSource = targetHistory?.success && !targetHistory.result?.items?.some((item) => item.url === sourceHistoryUrl);
  if (!sourceHistoryHasSource || !sourceHistoryHidesTarget || !targetHistoryHasTarget || !targetHistoryHidesSource) {
    throw new Error(`History crossed profiles or missed fixture visits: ${JSON.stringify({
      sourceHistoryHasSource,
      sourceHistoryHidesTarget,
      targetHistoryHasTarget,
      targetHistoryHidesSource,
    })}`);
  }

  const suggestionQuery = `source-${sourceUrl.split('/source-')[1]}`;
  const [sourceSuggestions, targetSuggestions] = await Promise.all([
    evaluate(sourceClient, `window.electronBrowser.getOmniboxSuggestions({ query: ${JSON.stringify(suggestionQuery)}, sequenceId: 1 }).then(value => value)`),
    evaluate(targetClient, `window.electronBrowser.getOmniboxSuggestions({ query: ${JSON.stringify(suggestionQuery)}, sequenceId: 2 }).then(value => value)`),
  ]);
  const sourceSuggestionVisible = sourceSuggestions?.suggestions?.some((item) => item.source === 'open-tab' && item.url === sourceUrl);
  const targetSuggestionHidden = !targetSuggestions?.suggestions?.some((item) => item.url === sourceUrl);
  if (!sourceSuggestionVisible || !targetSuggestionHidden) {
    throw new Error(`Omnibox suggestions crossed profiles: ${JSON.stringify({ sourceSuggestionVisible, targetSuggestionHidden })}`);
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
  const privateProfileBeforeClose = await evaluate(privateClient,
    'window.electronBrowser.getCurrentProfile().then(value => value.profile)');
  const originalPrivatePartition = privateProfileBeforeClose?.partition;
  if (typeof originalPrivatePartition !== 'string' || !originalPrivatePartition.startsWith('private:')) {
    throw new Error(`Could not capture the active private partition: ${JSON.stringify(privateProfileBeforeClose)}`);
  }
  const privateIndicatorVisible = await waitUntil('private window indicator', async () =>
    evaluate(privateClient, `(() => { const indicator = document.querySelector('[data-testid="private-window-indicator"]'); return indicator && getComputedStyle(indicator).display !== 'none' && indicator.children[1]?.textContent?.trim(); })()`)
  );
  if (privateIndicatorVisible !== 'Private window' && privateIndicatorVisible !== 'Janela privada') {
    throw new Error(`Private-window indicator is missing or mislabeled: ${JSON.stringify(privateIndicatorVisible)}`);
  }
  const privatePathCanary = `private-${Date.now()}`;
  const privateQueryCanary = `private-log-canary-${Date.now()}`;
  const privateUrl = `${fixtureBase}/${privatePathCanary}?token=${privateQueryCanary}`;
  const privateLogTab = await evaluate(privateClient,
    `window.electronBrowser.createTab(${JSON.stringify(privateUrl)}).then(value => value)`);
  if (!privateLogTab?.success) throw new Error(`Could not create a private logging fixture tab: ${JSON.stringify(privateLogTab)}`);
  const privateCanaryTarget = await waitForFixture(privateUrl);
  const privateCanaryClient = await CDP({ host, port, target: privateCanaryTarget });
  const privateStorageCanary = `private-storage-${Date.now()}`;
  const privateStorageSeeded = await evaluate(privateCanaryClient,
    `(() => { localStorage.setItem('oyvyo-private-smoke', ${JSON.stringify(privateStorageCanary)}); document.cookie = ${JSON.stringify(`oyvyo-private-smoke=${privateStorageCanary}; SameSite=Lax`)}; return { localStorage: localStorage.getItem('oyvyo-private-smoke'), cookie: document.cookie }; })()`);
  if (privateStorageSeeded?.localStorage !== privateStorageCanary || !privateStorageSeeded.cookie.includes(privateStorageCanary)) {
    throw new Error(`Could not seed private storage cleanup canaries: ${JSON.stringify(privateStorageSeeded)}`);
  }
  await privateCanaryClient.close();
  const privateSnapshot = await evaluate(privateClient,
    'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
  const privateDoesNotReadPersistentTabs = privateSnapshot?.success && !privateSnapshot.snapshot?.windows
    .some((window) => window.partition === sourceProfile.partition || window.tabs?.some((tab) => tab.url === targetUrl));
  if (!privateDoesNotReadPersistentTabs) {
    throw new Error('Private window exposed tabs from the persistent target profile.');
  }
  const privateSuggestions = await evaluate(privateClient,
    `window.electronBrowser.getOmniboxSuggestions({ query: ${JSON.stringify(suggestionQuery)}, sequenceId: 3 }).then(value => value)`);
  if (privateSuggestions?.suggestions?.some((item) => item.url === sourceUrl)) {
    throw new Error('Private window received a persistent-profile omnibox suggestion.');
  }
  const privateHistory = await evaluate(privateClient,
    'window.electronBrowser.queryHistory({ limit: 100 }).then(value => value)');
  if (!privateHistory?.success || privateHistory.result?.totalCount !== 0 || privateHistory.result?.items?.length !== 0) {
    throw new Error(`Private window exposed persistent history: ${JSON.stringify(privateHistory)}`);
  }

  const sourcePermissionSet = await evaluate(sourceClient,
    `window.electronBrowser.setSitePermission(${JSON.stringify(fixtureBase)}, 'camera', 'allow-always').then(value => value)`);
  const sourceMicrophonePermissionSet = await evaluate(sourceClient,
    `window.electronBrowser.setSitePermission(${JSON.stringify(fixtureBase)}, 'microphone', 'deny').then(value => value)`);
  const targetPermissionSet = await evaluate(targetClient,
    `window.electronBrowser.setSitePermission(${JSON.stringify(fixtureBase)}, 'microphone', 'deny').then(value => value)`);
  const targetCameraPermissionSet = await evaluate(targetClient,
    `window.electronBrowser.setSitePermission(${JSON.stringify(fixtureBase)}, 'camera', 'deny').then(value => value)`);
  if (!sourcePermissionSet?.success || !sourceMicrophonePermissionSet?.success || !targetPermissionSet?.success || !targetCameraPermissionSet?.success) {
    throw new Error(`Could not prepare profile-isolated permission decisions: ${JSON.stringify({ sourcePermissionSet, sourceMicrophonePermissionSet, targetPermissionSet, targetCameraPermissionSet })}`);
  }
  const [sourcePermissions, targetPermissions, privatePermissions] = await Promise.all([
    evaluate(sourceClient, `window.electronBrowser.getSitePermissions(${JSON.stringify(fixtureBase)}).then(value => value)`),
    evaluate(targetClient, `window.electronBrowser.getSitePermissions(${JSON.stringify(fixtureBase)}).then(value => value)`),
    evaluate(privateClient, `window.electronBrowser.getSitePermissions(${JSON.stringify(fixtureBase)}).then(value => value)`),
  ]);
  const hasDecision = (result, capability, decision) => result?.permissions?.some((item) =>
    item.capability === capability && item.decision === decision
  );
  if (!hasDecision(sourcePermissions, 'camera', 'allow-always') ||
      !hasDecision(sourcePermissions, 'microphone', 'deny') ||
      !hasDecision(targetPermissions, 'microphone', 'deny') ||
      !hasDecision(targetPermissions, 'camera', 'deny') ||
      privatePermissions?.permissions?.length !== 0) {
    throw new Error(`Site permission decisions crossed profile/private partitions: ${JSON.stringify({
      sourcePermissions,
      targetPermissions,
      privatePermissions,
    })}`);
  }

  const sourceMediaClient = await CDP({ host, port, target: sourceFixtureTarget });
  const sourceMediaState = await evaluate(sourceMediaClient,
    "navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(stream => { window.__profileIsolationStream = stream; const track = stream.getVideoTracks()[0]; return { readyState: track?.readyState, kind: track?.kind }; }).catch(error => ({ error: error.name }))");
  if (sourceMediaState?.readyState !== 'live' || sourceMediaState?.kind !== 'video') {
    throw new Error(`Allowed source-profile camera request did not produce a live fake video track: ${JSON.stringify(sourceMediaState)}`);
  }
  const mediaLifecycleEndpoint = `${fixtureBase}/_smoke/media-lifecycle`;
  const mediaLifecycleObserverInstalled = await evaluate(sourceMediaClient,
    `(() => { const track = window.__profileIsolationStream?.getVideoTracks()[0]; if (!track) return false; const report = event => { try { navigator.sendBeacon(${JSON.stringify(mediaLifecycleEndpoint)}, JSON.stringify({ event, readyState: track.readyState, enabled: track.enabled, muted: track.muted })); } catch {} }; track.addEventListener('ended', () => report('ended'), { once: true }); window.addEventListener('pagehide', () => report('pagehide'), { once: true }); return true; })()`);
  if (!mediaLifecycleObserverInstalled) throw new Error('Could not install the media lifecycle observer on the synthetic camera track.');
  const sourceMicrophoneState = await evaluate(sourceMediaClient,
    "navigator.mediaDevices.getUserMedia({ video: false, audio: true }).then(() => ({ granted: true })).catch(error => ({ error: error.name }))");
  if (sourceMicrophoneState?.error !== 'NotAllowedError') {
    throw new Error(`Source-profile microphone request did not honor its independent deny decision: ${JSON.stringify(sourceMicrophoneState)}`);
  }
  const targetMediaClient = await CDP({ host, port, target: targetFixtureTarget });
  const targetMediaState = await evaluate(targetMediaClient,
    "navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(() => ({ granted: true })).catch(error => ({ error: error.name }))");
  if (targetMediaState?.error !== 'NotAllowedError') {
    throw new Error(`Target-profile camera request did not honor its own deny decision: ${JSON.stringify(targetMediaState)}`);
  }
  let targetNavigationCount = 0;
  await targetMediaClient.Page.enable();
  targetMediaClient.Page.frameNavigated(() => { targetNavigationCount += 1; });
  await sleep(250);
  const targetNavigationCountBeforeSourceRevoke = targetNavigationCount;
  await evaluate(sourceClient,
    'window.__revokedSiteStreams = []; window.electronBrowser.onSitePermissionStreamRevoked(event => window.__revokedSiteStreams.push(event)); true');
  const sourcePermissionRevoked = await evaluate(sourceClient,
    `window.electronBrowser.revokeSitePermission(${JSON.stringify(fixtureBase)}, 'camera').then(value => value)`);
  if (!sourcePermissionRevoked?.success || !sourcePermissionRevoked.revoked) {
    throw new Error(`Could not revoke the active source-profile camera permission: ${JSON.stringify(sourcePermissionRevoked)}`);
  }
  await waitUntil('source-profile media revocation event', async () => evaluate(sourceClient,
    `window.__revokedSiteStreams.some(event => event.origin === ${JSON.stringify(fixtureBase)} && event.capability === 'camera')`));
  await waitUntil('visible source-profile media revocation fallback', async () => evaluate(sourceClient,
    `(() => { const toast = document.querySelector('.success-toast.show')?.textContent || ''; return toast.includes('A permissão da câmera foi revogada') && toast.includes('a página foi recarregada para interromper o stream'); })()`));
  const sourceNavigationAfterRevoke = await waitUntil('source-profile camera stream teardown reload', async () => {
    const type = await evaluate(sourceMediaClient, "performance.getEntriesByType('navigation')[0]?.type");
    return type === 'reload' ? type : undefined;
  });
  await waitUntil('media lifecycle beacon delivery', async () => mediaLifecycleSignals.some((signal) =>
    signal?.event === 'ended' || signal?.event === 'pagehide'), 5000).catch(() => undefined);
  const mediaTrackEndedDuringRevocation = mediaLifecycleSignals.some((signal) => signal?.event === 'ended'
    && signal.readyState === 'ended');
  await sleep(250);
  if (sourceNavigationAfterRevoke !== 'reload' || targetNavigationCount !== targetNavigationCountBeforeSourceRevoke) {
    throw new Error(`Camera revocation was not limited to its profile partition: ${JSON.stringify({
      sourceNavigationAfterRevoke,
      targetNavigationCountBeforeSourceRevoke,
      targetNavigationCountAfterSourceRevoke: targetNavigationCount,
      sourceProfilePartition: sourceProfile.partition,
      targetProfilePartition: targetProfileId,
      targetProfile: (await evaluate(targetClient, 'window.electronBrowser.getCurrentProfile().then(value => value)'))?.profile,
    })}`);
  }
  await evaluate(sourceMediaClient,
    "window.__promptedMediaResult = navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(stream => { window.__promptedMediaStream = stream; return { readyState: stream.getVideoTracks()[0]?.readyState }; }).catch(error => ({ error: error.name })); true");
  await waitUntil('site permission prompt rendered in owning profile window', async () => evaluate(sourceClient,
    `Array.from(document.querySelectorAll('[role="dialog"]')).some(dialog => dialog.textContent?.includes(${JSON.stringify(fixtureBase)}))`));
  const resolvedPromptButton = await evaluate(sourceClient,
    "(() => { const dialog = Array.from(document.querySelectorAll('[role=\"dialog\"]')).find(node => node.textContent?.includes('Permitir desta vez')); const button = Array.from(dialog?.querySelectorAll('button') || []).find(node => node.textContent?.includes('Permitir desta vez')); if (!button) return false; button.click(); return true; })()");
  if (resolvedPromptButton !== true) throw new Error('The owning profile window did not expose an allow-once site-permission action.');
  const promptedMediaState = await waitUntil('allow-once camera stream', async () => {
    const result = await evaluate(sourceMediaClient, 'window.__promptedMediaResult');
    return result?.readyState === 'live' || result?.error ? result : undefined;
  });
  if (promptedMediaState?.readyState !== 'live') {
    throw new Error(`The allow-once prompt did not grant the requested camera capability: ${JSON.stringify(promptedMediaState)}`);
  }
  const permissionsAfterAllowOnce = await evaluate(sourceClient,
    `window.electronBrowser.getSitePermissions(${JSON.stringify(fixtureBase)}).then(value => value)`);
  if (hasDecision(permissionsAfterAllowOnce, 'camera', 'allow-always') || hasDecision(permissionsAfterAllowOnce, 'camera', 'deny')) {
    throw new Error('The allow-once camera decision was incorrectly persisted.');
  }
  await evaluate(sourceMediaClient,
    'window.__promptedMediaStream?.getTracks().forEach(track => track.stop()); true');
  const rearmUrl = `${fixtureBase}/permission-prompt-rearm-${Date.now()}`;
  await sourceMediaClient.Page.navigate({ url: rearmUrl });
  await waitForFixture(rearmUrl);
  await evaluate(sourceMediaClient,
    "window.__dismissedMediaResult = navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(() => ({ granted: true })).catch(error => ({ error: error.name })); true");
  await waitUntil('second site permission prompt before navigation', async () => evaluate(sourceClient,
    `Array.from(document.querySelectorAll('[role="dialog"]')).some(dialog => dialog.textContent?.includes(${JSON.stringify(fixtureBase)}))`));
  const dismissalUrl = `${fixtureBase}/permission-prompt-dismiss-${Date.now()}`;
  await sourceMediaClient.Page.navigate({ url: dismissalUrl });
  await waitForFixture(dismissalUrl);
  await waitUntil('stale site permission prompt dismissed after navigation', async () =>
    !(await evaluate(sourceClient, `Array.from(document.querySelectorAll('[role="dialog"]')).some(dialog => dialog.textContent?.includes(${JSON.stringify(fixtureBase)}))`)));
  await sourceMediaClient.close();
  await targetMediaClient.close();

  let mediaCaptureTabTeardownVerified = false;
  let mediaCaptureWindowTeardownVerified = false;
  if (process.env.OYVYO_PROFILE_SMOKE_MEDIA_CAPTURE_TAB_CLOSE === '1') {
    const allowMediaForTeardown = await evaluate(sourceClient,
      `window.electronBrowser.setSitePermission(${JSON.stringify(fixtureBase)}, 'camera', 'allow-always').then(value => value)`);
    if (!allowMediaForTeardown?.success) {
      throw new Error(`Could not allow the synthetic camera for the tab-close teardown scenario: ${JSON.stringify(allowMediaForTeardown)}`);
    }
    const mediaCloseUrl = `${fixtureBase}/media-capture-tab-close-${Date.now()}`;
    const mediaCloseTab = await evaluate(sourceClient,
      `window.electronBrowser.createTab(${JSON.stringify(mediaCloseUrl)}).then(value => value)`);
    if (!mediaCloseTab?.success || !mediaCloseTab.tabId) {
      throw new Error(`Could not create the media-capture teardown tab: ${JSON.stringify(mediaCloseTab)}`);
    }
    const mediaCloseTarget = await waitForFixture(mediaCloseUrl);
    const mediaCloseClient = await CDP({ host, port, target: mediaCloseTarget });
    const liveMediaState = await evaluate(mediaCloseClient,
      `navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(stream => { window.__mediaCloseStream = stream; const track = stream.getVideoTracks()[0]; const report = event => { try { navigator.sendBeacon(${JSON.stringify(`${fixtureBase}/_smoke/media-lifecycle`)}, JSON.stringify({ scenario: 'tab-close', event, readyState: track.readyState, enabled: track.enabled, muted: track.muted })); } catch {} }; track.addEventListener('ended', () => report('ended'), { once: true }); window.addEventListener('pagehide', () => report('pagehide'), { once: true }); return { readyState: track.readyState, kind: track.kind }; }).catch(error => ({ error: error.name }))`);
    if (liveMediaState?.readyState !== 'live' || liveMediaState?.kind !== 'video') {
      throw new Error(`Synthetic camera was not live before closing its tab: ${JSON.stringify(liveMediaState)}`);
    }
    const closeMediaTabResult = await evaluate(sourceClient,
      `window.electronBrowser.closeTab(${JSON.stringify(mediaCloseTab.tabId)}).then(value => value)`);
    if (!closeMediaTabResult?.success) {
      throw new Error(`Could not close the active media-capture tab: ${JSON.stringify(closeMediaTabResult)}`);
    }
    await waitUntil('media capture tab renderer teardown', async () =>
      !(await CDP.List({ host, port })).some((target) => target.id === mediaCloseTarget.id), 15000);
    await waitUntil('media capture tab pagehide beacon', async () => mediaLifecycleSignals.some((signal) =>
      signal?.scenario === 'tab-close' && signal?.event === 'pagehide'), 5000);
    await mediaCloseClient.close().catch(() => undefined);
    mediaCaptureTabTeardownVerified = true;
    progress('media-capture-tab-close-renderer-teardown-verified', {
      trackWasLiveBeforeClose: true,
      pagehideReported: true,
      rendererTargetDestroyed: true,
    });
  }
  if (process.env.OYVYO_PROFILE_SMOKE_MEDIA_CAPTURE_WINDOW_CLOSE === '1') {
    const allowMediaForWindowTeardown = await evaluate(sourceClient,
      `window.electronBrowser.setSitePermission(${JSON.stringify(fixtureBase)}, 'camera', 'allow-always').then(value => value)`);
    if (!allowMediaForWindowTeardown?.success) {
      throw new Error(`Could not allow the synthetic camera for the window-close teardown scenario: ${JSON.stringify(allowMediaForWindowTeardown)}`);
    }
    const mediaCloseUrl = `${fixtureBase}/media-capture-window-close-${Date.now()}`;
    const mediaCloseTab = await evaluate(sourceClient,
      `window.electronBrowser.createTab(${JSON.stringify(mediaCloseUrl)}).then(value => value)`);
    if (!mediaCloseTab?.success || !mediaCloseTab.tabId) {
      throw new Error(`Could not create the media-capture window teardown tab: ${JSON.stringify(mediaCloseTab)}`);
    }
    const mediaCloseTarget = await waitForFixture(mediaCloseUrl);
    const movedToWindow = await evaluate(sourceClient,
      `window.electronBrowser.openTabInNewWindow(${JSON.stringify(mediaCloseTab.tabId)}).then(value => value)`);
    if (!movedToWindow?.success) {
      throw new Error('Could not move the media-capture fixture into its disposable profile window.');
    }
    const excludedWindows = new Set([sourceTarget.id, targetResult.target.id, privateTargetId]);
    const mediaOwnerWindow = await waitUntil('media-capture owner profile window', () =>
      findProfileClient((current) => current?.success && current.profile?.id === sourceProfile.id, excludedWindows));
    const mediaOwnerWindowClient = mediaOwnerWindow.client;
    const mediaOwnerFixture = await CDP({ host, port, target: mediaCloseTarget });
    const liveMediaState = await evaluate(mediaOwnerFixture,
      `navigator.mediaDevices.getUserMedia({ video: true, audio: false }).then(stream => { window.__mediaCloseStream = stream; const track = stream.getVideoTracks()[0]; const report = event => { try { navigator.sendBeacon(${JSON.stringify(`${fixtureBase}/_smoke/media-lifecycle`)}, JSON.stringify({ scenario: 'window-close', event, readyState: track.readyState, enabled: track.enabled, muted: track.muted })); } catch {} }; track.addEventListener('ended', () => report('ended'), { once: true }); window.addEventListener('pagehide', () => report('pagehide'), { once: true }); return { readyState: track.readyState, kind: track.kind }; }).catch(error => ({ error: error.name }))`);
    if (liveMediaState?.readyState !== 'live' || liveMediaState?.kind !== 'video') {
      throw new Error(`Synthetic camera was not live before closing its owner window: ${JSON.stringify(liveMediaState)}`);
    }
    const closeOwnerWindow = await withTimeout(
      evaluate(mediaOwnerWindowClient, 'window.electronBrowser.closeWindow().then(value => value)')
        .catch(() => ({ transportClosed: true })),
      10000,
      'closing the media-capture owner window',
    );
    if (closeOwnerWindow?.success === false) {
      throw new Error(`The media-capture owner window refused to close: ${JSON.stringify(closeOwnerWindow)}`);
    }
    try { await mediaOwnerWindowClient.close(); } catch { /* the owner target may detach during close */ }
    await waitUntil('media capture owner window renderer teardown', async () =>
      !(await CDP.List({ host, port })).some((target) => target.id === mediaOwnerWindow.target.id || target.id === mediaCloseTarget.id), 15000);
    await waitUntil('media capture window-close pagehide beacon', async () => mediaLifecycleSignals.some((signal) =>
      signal?.scenario === 'window-close' && signal?.event === 'pagehide'), 5000);
    try { await mediaOwnerFixture.close(); } catch { /* the fixture target is destroyed with its owner window */ }
    mediaCaptureWindowTeardownVerified = true;
    progress('media-capture-window-close-renderer-teardown-verified', {
      trackWasLiveBeforeClose: true,
      pagehideReported: true,
      ownerWindowAndRendererDestroyed: true,
    });
  }

  const downloadsRoot = path.join(userData, 'downloads');
  const sourceDownloads = path.join(downloadsRoot, 'source-profile');
  const targetDownloads = path.join(downloadsRoot, 'target-profile');
  const cancelSourceDownloadFromNativeDialog = process.env.OYVYO_PROFILE_SMOKE_CANCEL_DOWNLOAD_DIALOG === '1';
  fs.mkdirSync(sourceDownloads, { recursive: true });
  fs.mkdirSync(targetDownloads, { recursive: true });
  for (const [client, directory] of [
    [sourceClient, sourceDownloads],
    [targetClient, targetDownloads],
    [privateClient, targetDownloads],
  ]) {
    const askEveryTime = cancelSourceDownloadFromNativeDialog && client === sourceClient;
    const updated = await evaluate(client,
      `window.electronBrowser.updateBrowserSettings({ downloads: { downloadDirectory: ${JSON.stringify(directory)}, askEveryTime: ${JSON.stringify(askEveryTime)} } }).then(value => value)`);
    if (!updated?.success || updated.settings?.downloads?.downloadDirectory !== directory
      || updated.settings?.downloads?.askEveryTime !== askEveryTime) {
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
  if (cancelSourceDownloadFromNativeDialog) {
    await waitUntil('native save dialog cancellation event', async () => evaluate(sourceClient,
      `window.__profileDownloadEvents.some(event => event.filename === ${JSON.stringify(sourceDownloadName)} && event.state === 'cancelled')`));
    if (fs.existsSync(path.join(sourceDownloads, sourceDownloadName))) {
      throw new Error('Cancelling the native save dialog left a file in the isolated downloads directory.');
    }
    const resetSettings = await evaluate(sourceClient,
      `window.electronBrowser.updateBrowserSettings({ downloads: { downloadDirectory: ${JSON.stringify(sourceDownloads)}, askEveryTime: false } }).then(value => value)`);
    if (!resetSettings?.success) throw new Error('Could not restore the temporary profile download settings after native dialog cancellation.');
    progress('native-download-dialog-cancelled', { fileCreated: false, isolatedUserData: true });
  } else {
    await waitForOwnedDownload(sourceClient, sourceDownloadName);
  }
  await sleep(250);
  const [sourceDownloadEvents, targetDownloadEvents, privateDownloadEvents] = await Promise.all([
    evaluate(sourceClient, 'window.__profileDownloadEvents'),
    evaluate(targetClient, 'window.__profileDownloadEvents'),
    evaluate(privateClient, 'window.__profileDownloadEvents'),
  ]);
  const sourceDownloadWasCancelled = cancelSourceDownloadFromNativeDialog
    ? sourceDownloadEvents?.some((event) => event.filename === sourceDownloadName && event.state === 'cancelled')
    : fs.existsSync(path.join(sourceDownloads, sourceDownloadName))
      && sourceDownloadEvents?.some((event) => event.filename === sourceDownloadName && event.state === 'completed');
  if (!sourceDownloadWasCancelled ||
      targetDownloadEvents?.some((event) => event.filename === sourceDownloadName) ||
      privateDownloadEvents?.some((event) => event.filename === sourceDownloadName)) {
    throw new Error('Source-profile download did not reach the expected state or crossed into another profile/private window.');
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
      sourceDownloadQuery.result.items.find((item) => item.filename === sourceDownloadName)?.state !== (cancelSourceDownloadFromNativeDialog ? 'cancelled' : 'completed') ||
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

  let nativeDownloadDialogWindowCloseRace = false;
  if (process.env.OYVYO_PROFILE_SMOKE_CLOSE_WINDOW_DURING_DOWNLOAD_DIALOG === '1') {
    const raceSettings = await evaluate(sourceClient,
      `window.electronBrowser.updateBrowserSettings({ downloads: { downloadDirectory: ${JSON.stringify(sourceDownloads)}, askEveryTime: true } }).then(value => value)`);
    if (!raceSettings?.success || raceSettings.settings?.downloads?.askEveryTime !== true) {
      throw new Error(`Could not enable the native save dialog for the close-race scenario: ${JSON.stringify(raceSettings)}`);
    }

    const raceUrl = `${fixtureBase}/download-dialog-window-close-${Date.now()}`;
    const raceTab = await evaluate(sourceClient,
      `window.electronBrowser.createTab(${JSON.stringify(raceUrl)}).then(value => value)`);
    if (!raceTab?.success || !raceTab.tabId) {
      throw new Error(`Could not create the disposable download-dialog window tab: ${JSON.stringify(raceTab)}`);
    }
    await waitForFixture(raceUrl);
    const movedToWindow = await evaluate(sourceClient,
      `window.electronBrowser.openTabInNewWindow(${JSON.stringify(raceTab.tabId)}).then(value => value)`);
    if (!movedToWindow?.success) throw new Error('Could not create a disposable same-profile window for the download-dialog race.');
    const raceWindowResult = await waitUntil('disposable same-profile window', () =>
      findProfileClient((current) => current?.success && current.profile?.id === sourceProfile.id,
        new Set([sourceTarget.id, targetResult.target.id, privateTargetId])));
    const raceWindowClient = raceWindowResult.client;
    const raceWindowTabState = await evaluate(raceWindowClient,
      'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
    if (!raceWindowTabState?.snapshot?.windows?.some((window) => window.tabs?.some((tab) => tab.url === raceUrl))) {
      throw new Error('The disposable same-profile window did not own the download fixture tab.');
    }
    await evaluate(raceWindowClient,
      'window.__profileDownloadEvents = []; window.electronBrowser.onDownloadUpdated(event => window.__profileDownloadEvents.push({ filename: event.item.filename, state: event.item.state })); true');
    const raceDownloadName = `window-close-race-${Date.now()}.txt`;
    await raceWindowClient.Page.bringToFront();
    const racePageTarget = await waitForFixture(raceUrl);
    await triggerDownload(racePageTarget, raceDownloadName);
    await waitUntil('native-dialog download entering the owner profile', async () => evaluate(raceWindowClient,
      `window.__profileDownloadEvents.some(event => event.filename === ${JSON.stringify(raceDownloadName)} && event.state === 'progressing')`));
    progress('native-download-dialog-close-race-pending', { ownerProfile: sourceProfile.id, ownerWindowTarget: raceWindowResult.target.id });
    const closeDelayMs = Math.min(30000, Math.max(1000,
      Number(process.env.OYVYO_PROFILE_SMOKE_DIALOG_CLOSE_DELAY_MS) || 3000));
    await sleep(closeDelayMs);
    const raceWindowClose = await withTimeout(
      evaluate(raceWindowClient, 'window.electronBrowser.closeWindow().then(value => value)')
        .catch(() => ({ transportClosed: true })),
      10000,
      'closing the owner window while the native save dialog is open',
    );
    if (raceWindowClose?.success === false) {
      throw new Error(`The disposable dialog owner window refused to close: ${JSON.stringify(raceWindowClose)}`);
    }
    try { await raceWindowClient.close(); } catch { /* the owner target may detach during close */ }
    await waitUntil('download-dialog owner window teardown', async () =>
      !(await CDP.List({ host, port })).some((target) => target.id === raceWindowResult.target.id), 15000);

    let cancelledRaceDownload;
    try {
      cancelledRaceDownload = await waitUntil('download cancellation after owner window teardown', async () => {
        const query = await evaluate(sourceClient, 'window.electronBrowser.queryDownloads().then(value => value)');
        return query?.success && query.result?.items?.find((item) => item.filename === raceDownloadName)?.state === 'cancelled'
          ? query.result.items.find((item) => item.filename === raceDownloadName)
          : undefined;
      }, 15000);
    } catch (error) {
      const [query, remainingWindows] = await Promise.all([
        evaluate(sourceClient, 'window.electronBrowser.queryDownloads().then(value => value)'),
        CDP.List({ host, port }),
      ]);
      const observedDownload = query?.result?.items?.find((item) => item.filename === raceDownloadName);
      throw new Error(`${error.message}; close-race observation: ${JSON.stringify({ success: query?.success, download: observedDownload, ownerTargetPresent: remainingWindows.some((target) => target.id === raceWindowResult.target.id), remainingProfileTargets: remainingWindows.filter((target) => target.type === 'page' && /index\\.html/.test(target.url)).map((target) => ({ id: target.id, title: target.title })) })}`);
    }
    if (fs.existsSync(path.join(sourceDownloads, raceDownloadName))) {
      throw new Error('Closing the native save-dialog owner window left a download file behind.');
    }
    const [sourceStillResponsive, targetStillResponsive, targetRaceDownloadQuery] = await Promise.all([
      evaluate(sourceClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)'),
      evaluate(targetClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)'),
      evaluate(targetClient, 'window.electronBrowser.queryDownloads().then(value => value)'),
    ]);
    if (!sourceStillResponsive?.success || !targetStillResponsive?.success ||
        !targetRaceDownloadQuery?.success ||
        targetRaceDownloadQuery.result?.items?.some((item) => item.filename === raceDownloadName)) {
      throw new Error(`Closing the dialog owner disturbed another profile window or exposed its download: ${JSON.stringify({ source: sourceStillResponsive?.success, target: targetStillResponsive?.success, targetHasDownload: targetRaceDownloadQuery?.result?.items?.some((item) => item.filename === raceDownloadName) })}`);
    }
    const resetRaceSettings = await evaluate(sourceClient,
      `window.electronBrowser.updateBrowserSettings({ downloads: { downloadDirectory: ${JSON.stringify(sourceDownloads)}, askEveryTime: false } }).then(value => value)`);
    if (!resetRaceSettings?.success) throw new Error('Could not restore temporary download settings after the window-close race.');
    nativeDownloadDialogWindowCloseRace = cancelledRaceDownload.state === 'cancelled';
    progress('native-download-dialog-window-close-race-verified', { state: cancelledRaceDownload.state, fileCreated: false, otherProfileWindowsResponsive: true });
  }

  let multiDirtyTabClosePreservedCancelledTab = false;
  if (process.env.OYVYO_PROFILE_SMOKE_DIRTY_CLOSE === '1') {
    const dirtyUrls = [
      `${fixtureBase}/dirty-first-${Date.now()}`,
      `${fixtureBase}/dirty-second-${Date.now()}`,
    ];
    const dirtyTabs = await Promise.all(dirtyUrls.map((url) =>
      evaluate(targetClient, `window.electronBrowser.createTab(${JSON.stringify(url)}).then(value => value)`)));
    if (dirtyTabs.some((tab) => !tab?.success || !tab.tabId)) {
      throw new Error(`Could not create dirty close fixtures: ${JSON.stringify(dirtyTabs)}`);
    }
    const dirtyPageTargets = await Promise.all(dirtyUrls.map(waitForFixture));
    const dirtyPageClients = await Promise.all(dirtyPageTargets.map((target) => CDP({ host, port, target })));
    const settingsDismissed = await evaluate(targetClient,
      `(() => { const button = [...document.querySelectorAll('button[title="Fechar (ESC)"]')].find((item) => item.offsetParent !== null); button?.click(); return !document.querySelector('.settings-modal-overlay.active'); })()`);
    if (!settingsDismissed) throw new Error('Could not expose the active BrowserView for trusted beforeunload input.');
    if (process.env.OYVYO_PROFILE_SMOKE_INTERACTIVE_DIRTY === '1') {
      await targetClient.Page.bringToFront();
      const foregroundDirtyTab = await evaluate(targetClient,
        `window.electronBrowser.switchTab(${JSON.stringify(dirtyTabs[1].tabId)}).then(value => value)`);
      if (!foregroundDirtyTab?.success) {
        throw new Error(`Could not foreground the dirty-tab smoke window: ${JSON.stringify(foregroundDirtyTab)}`);
      }
      console.error('Interactive dirty-tab proof: edit both visible fixture inputs, press Enter in the smoke terminal, then choose “Fechar aba” for the first prompt and “Ficar na página” for the second.');
      await new Promise((resolve) => process.stdin.once('data', resolve));
    }
    for (let index = 0; index < dirtyPageClients.length; index += 1) {
      const dirtyPageClient = dirtyPageClients[index];
      const activatedDirtyTab = await evaluate(targetClient,
        `window.electronBrowser.switchTab(${JSON.stringify(dirtyTabs[index].tabId)}).then(value => value)`);
      if (!activatedDirtyTab?.success) {
        throw new Error(`Could not activate dirty close fixture ${index + 1}: ${JSON.stringify(activatedDirtyTab)}`);
      }
      await dirtyPageClient.Page.bringToFront();
      // A beforeunload confirmation requires a user activation in Chromium.
      // Focus the rendered control, then use CDP keyboard input instead of
      // setting the dirty flag from page script.
      if (process.env.OYVYO_PROFILE_SMOKE_INTERACTIVE_DIRTY !== '1') {
        await evaluate(dirtyPageClient, 'document.querySelector("#unsaved")?.focus()');
        const focusedControl = await evaluate(dirtyPageClient, 'document.activeElement?.id');
        if (focusedControl !== 'unsaved') {
          throw new Error(`Dirty close fixture input did not receive focus: ${JSON.stringify(focusedControl)}`);
        }
        await dirtyPageClient.Input.dispatchMouseEvent({ type: 'mouseMoved', x: 20, y: 20 });
        await dirtyPageClient.Input.dispatchMouseEvent({ type: 'mousePressed', x: 20, y: 20, button: 'left', clickCount: 1 });
        await dirtyPageClient.Input.dispatchMouseEvent({ type: 'mouseReleased', x: 20, y: 20, button: 'left', clickCount: 1 });
        await dirtyPageClient.Input.insertText({ text: 'edited' });
      }
      const dirtyState = await evaluate(dirtyPageClient,
        '({ dirty: window.__dirty, value: document.querySelector("#unsaved")?.value })');
      if (!dirtyState?.dirty || dirtyState.value === 'saved') {
        throw new Error(`Dirty close fixture did not receive trusted input: ${JSON.stringify(dirtyState)}`);
      }
    }
    const beforeClose = await evaluate(targetClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
    const priorRevision = beforeClose?.snapshot?.revision;
    const batchResult = await evaluate(targetClient,
      `window.electronBrowser.closeTabs({ tabIds: ${JSON.stringify(dirtyTabs.map((tab) => tab.tabId))} }).then(value => value)`);
    const afterClose = await evaluate(targetClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
    const survivingId = dirtyTabs[1].tabId;
    const survivingTab = afterClose?.snapshot?.windows?.flatMap((window) => window.tabs ?? [])
      .find((tab) => tab.id === survivingId);
    if (batchResult?.success !== false ||
        !batchResult.closed?.includes(dirtyTabs[0].tabId) ||
        !batchResult.cancelled?.includes(survivingId) ||
        !survivingTab?.active ||
        afterClose.snapshot.revision <= priorRevision) {
      throw new Error(`Batch close did not preserve the tab whose native beforeunload chose stay: ${JSON.stringify({ batchResult, before: priorRevision, after: afterClose?.snapshot?.revision, survivingTab })}`);
    }
    const dirtyPageClient = dirtyPageClients[1];
    await evaluate(dirtyPageClient, 'window.__dirty = false');
    const cleanClose = await evaluate(targetClient,
      `window.electronBrowser.closeTab(${JSON.stringify(survivingId)}).then(value => value)`);
    await Promise.all(dirtyPageClients.map((client) => client.close()));
    if (!cleanClose?.success) throw new Error(`Could not clean up surviving dirty fixture: ${JSON.stringify(cleanClose)}`);
    multiDirtyTabClosePreservedCancelledTab = true;
    progress('multi-dirty-tab-close-verified');
  }

  const rendererCrashUrl = `${fixtureBase}/renderer-crash-${Date.now()}`;
  const rendererCrashTab = await evaluate(targetClient,
    `window.electronBrowser.createTab(${JSON.stringify(rendererCrashUrl)}).then(value => value)`);
  if (!rendererCrashTab?.success) throw new Error('Could not create the installed renderer-crash fixture.');
  const rendererCrashTarget = await waitForFixture(rendererCrashUrl);
  const rendererCrashClient = await CDP({ host, port, target: rendererCrashTarget });
  const crashRequest = await evaluate(targetClient,
    `window.electronBrowser.smokeCrashTab(${JSON.stringify(rendererCrashTab.tabId)}).then(value => value)`);
  if (!crashRequest?.success) throw new Error(`Installed renderer-crash trigger failed: ${JSON.stringify(crashRequest)}`);
  const crashedSnapshot = await waitUntil('per-tab renderer crash state', async () => {
    const tabList = await evaluate(targetClient, 'window.electronBrowser.getTabList().then(value => value)');
    const crashedTab = tabList?.tabs?.find((tab) => tab.id === rendererCrashTab.tabId);
    return crashedTab?.rendererState === 'crashed' ? tabList : undefined;
  }, 15000);
  if (!crashedSnapshot) throw new Error('Renderer crash did not publish a per-tab recovery state.');
  const reloadCrashTab = await evaluate(targetClient, 'window.electronBrowser.reload().then(value => value)');
  if (!reloadCrashTab?.success) throw new Error('The crashed tab did not accept a reload action.');
  await waitForFixture(rendererCrashUrl);
  const sourceStillResponsiveAfterCrash = await evaluate(sourceClient,
    'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
  if (!sourceStillResponsiveAfterCrash?.success) throw new Error('Renderer recovery disrupted the other profile window.');
  try {
    await Promise.race([rendererCrashClient.close(), sleep(1500)]);
  } catch { /* renderer crash may already have detached it */ }
  progress('renderer-crash-recovery-verified');

  let privateDownloadContinuedInBackground = false;
  let activePrivateDownloadName;
  if (process.env.OYVYO_PROFILE_SMOKE_PRIVATE_DOWNLOAD_CLOSE === '1') {
    progress('active-private-download-starting');
    activePrivateDownloadName = `private-active-${Date.now()}.bin`;
    const activeUrl = `${fixtureBase}/private-active-download-${Date.now()}`;
    const activeTab = await evaluate(privateClient,
      `window.electronBrowser.createTab(${JSON.stringify(activeUrl)}).then(value => value)`);
    if (!activeTab?.success) throw new Error('Could not create the active private-download fixture tab.');
    const activeTarget = await waitForFixture(activeUrl);
    const activeDownloadClient = await CDP({ host, port, target: activeTarget });
    try {
      await evaluate(activeDownloadClient,
        `(() => { const link = document.createElement('a'); link.href = ${JSON.stringify(`${fixtureBase}/held-download/${activePrivateDownloadName}`)}; link.download = ${JSON.stringify(activePrivateDownloadName)}; document.body.appendChild(link); link.click(); link.remove(); return true; })()`);
    } finally {
      await activeDownloadClient.close();
    }
    await waitUntil('active private download before closing its last window', async () =>
      evaluate(privateClient, `window.__profileDownloadEvents.some(event => event.filename === ${JSON.stringify(activePrivateDownloadName)} && event.state === 'progressing')`),
    15000);
    if (!heldDownloadResponses.has(activePrivateDownloadName)) {
      await waitUntil('held private download response', async () => heldDownloadResponses.has(activePrivateDownloadName), 5000);
    }
  }
  const closePrivateWindow = await Promise.race([
    evaluate(privateClient, 'window.electronBrowser.closeWindow().then(value => value)')
      .catch(() => ({ transportClosed: true })),
    sleep(10000).then(() => null),
  ]);
  if (closePrivateWindow === null || closePrivateWindow?.success === false) {
    throw new Error(`Private window did not close cleanly: ${JSON.stringify(closePrivateWindow)}`);
  }
  progress('private-window-close-requested', { activePrivateDownload: Boolean(activePrivateDownloadName) });
  if (activePrivateDownloadName) {
    const response = heldDownloadResponses.get(activePrivateDownloadName);
    if (!response) throw new Error('Active private download response disappeared before background continuation.');
    response.end(Buffer.alloc(65536 - 1024, 0x42));
    heldDownloadResponses.delete(activePrivateDownloadName);
    await waitUntil('continued private download file completion', async () => {
      const output = path.join(targetDownloads, activePrivateDownloadName);
      return fs.existsSync(output) && fs.statSync(output).size === 65536;
    }, 15000);
    const completedDownload = fs.statSync(path.join(targetDownloads, activePrivateDownloadName));
    if (completedDownload.size !== 65536) {
      throw new Error(`Continued private download has unexpected size ${completedDownload.size}.`);
    }
    privateDownloadContinuedInBackground = true;
    progress('private-download-completed', { bytes: completedDownload.size });
  }
  // Release the CDP attachment before asserting target teardown. A remote
  // debugger client can keep a closed WebContents represented in the target
  // list while Electron finishes disposing its inspector target.
  try {
    if (privateClient) {
      await Promise.race([privateClient.close(), sleep(1500)]);
    }
  } catch { /* the close request may already have detached it */ }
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
  progress('private-window-target-destroyed');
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

  const closeSecondaryProfileWindow = await Promise.race([
    evaluate(targetClient, 'window.electronBrowser.closeWindow().then(value => value)')
      .catch(() => ({ transportClosed: true })),
    sleep(10000).then(() => null),
  ]);
  if (closeSecondaryProfileWindow === null || closeSecondaryProfileWindow?.success === false) {
    throw new Error(`Secondary profile window did not close cleanly: ${JSON.stringify(closeSecondaryProfileWindow)}`);
  }
  try { await targetClient?.close(); } catch { /* the close request may have detached CDP */ }
  targetClient = undefined;
  await waitUntil('secondary profile window target teardown', async () => {
    const targets = await CDP.List({ host, port });
    return targets.some((target) => target.id === targetResult.target.id) ? undefined : true;
  }, 15000);
  const targetSessionPath = path.join(userData, 'profiles', targetProfileId, 'browser-session.json');
  const targetSessionEnvelope = await waitUntil('secondary profile session snapshot on disk', async () => {
    if (!fs.existsSync(targetSessionPath)) return undefined;
    const envelope = JSON.parse(fs.readFileSync(targetSessionPath, 'utf8'));
    const snapshot = envelope?.data;
    const closedWindow = snapshot?.windows?.find((window) => window.tabs?.some((tab) => tab.url === targetUrl));
    return closedWindow && Number.isSafeInteger(closedWindow.activeTabIndex) ? envelope : undefined;
  }, 10000);
  if (targetSessionEnvelope.data.profileId !== targetProfileId ||
      !targetSessionEnvelope.data.windows.some((window) => window.tabs?.some((tab) => tab.url === targetUrl))) {
    throw new Error('The secondary profile session snapshot omitted its owner or tabs.');
  }
  const sourceProfileAfterSecondaryClose = await evaluate(sourceClient,
    'window.electronBrowser.getCurrentProfile().then(value => value)');
  const sourceCanCreateTab = await evaluate(sourceClient,
    `window.electronBrowser.createTab(${JSON.stringify(`${fixtureBase}/source-survivor-${Date.now()}`)}).then(value => value)`);
  if (sourceProfileAfterSecondaryClose?.profile?.id !== sourceProfile.id || !sourceCanCreateTab?.success) {
    throw new Error(`Closing the secondary profile window affected the source window: ${JSON.stringify({ sourceProfileAfterSecondaryClose, sourceCanCreateTab })}`);
  }
  const restartFixtureUrl = `${fixtureBase}/clean-shutdown-restart-${Date.now()}`;
  const restartFixtureTab = await evaluate(sourceClient,
    `window.electronBrowser.createTab(${JSON.stringify(restartFixtureUrl)}).then(value => value)`);
  if (!restartFixtureTab?.success) throw new Error('Could not create the clean shutdown restart fixture.');
  await waitForFixture(restartFixtureUrl);
  const restoreSettings = await evaluate(sourceClient,
    "window.electronBrowser.updateBrowserSettings({ startup: { mode: 'restore' } }).then(value => value)");
  if (!restoreSettings?.success) throw new Error(`Could not enable session restore for the clean restart proof: ${JSON.stringify(restoreSettings)}`);

  const logText = logs.join('');
  const leakedUrlDetails = [sourcePathCanary, sourceQueryCanary, privatePathCanary, privateQueryCanary]
    .filter((canary) => logText.includes(canary));
  if (leakedUrlDetails.length) {
    throw new Error(`Browser logs exposed URL path/query values: ${JSON.stringify(leakedUrlDetails)}`);
  }

  const finalWindowClose = await Promise.race([
    evaluate(sourceClient, 'window.electronBrowser.closeWindow().then(value => value)')
      .catch(() => ({ transportClosed: true })),
    sleep(10000).then(() => null),
  ]);
  if (finalWindowClose === null || finalWindowClose?.success === false) {
    throw new Error(`Last persistent window did not close cleanly: ${JSON.stringify(finalWindowClose)}`);
  }
  try { await sourceClient?.close(); } catch { /* close may have detached CDP */ }
  sourceClient = undefined;
  await Promise.race([
    new Promise((resolve, reject) => {
      if (app.exitCode !== null) return app.exitCode === 0 ? resolve() : reject(new Error(`Clean shutdown exited ${app.exitCode}.`));
      app.once('exit', (code) => code === 0 ? resolve() : reject(new Error(`Clean shutdown exited ${code}.`)));
    }),
    sleep(20000).then(() => { throw new Error('App did not exit after the last persistent window closed.'); }),
  ]);
  app = null;

  const sourceSessionPath = path.join(userData, 'profiles', sourceProfile.id, 'browser-session.json');
  const cleanSourceEnvelope = await waitUntil('clean source-profile session snapshot on disk', async () => {
    if (!fs.existsSync(sourceSessionPath)) return undefined;
    const envelope = JSON.parse(fs.readFileSync(sourceSessionPath, 'utf8'));
    return envelope?.data?.cleanExit === true ? envelope : undefined;
  }, 10000);
  const cleanSourceWindow = cleanSourceEnvelope.data.windows?.find((window) =>
    window.tabs?.some((tab) => tab.url === restartFixtureUrl));
  if (cleanSourceEnvelope.data.profileId !== sourceProfile.id || !cleanSourceWindow ||
      cleanSourceWindow.activeTabIndex < 0 || !cleanSourceWindow.tabs[cleanSourceWindow.activeTabIndex] ||
      cleanSourceWindow.tabs[cleanSourceWindow.activeTabIndex].url !== restartFixtureUrl) {
    throw new Error(`Clean shutdown snapshot did not retain the owner, restart fixture, and active selection: ${JSON.stringify(cleanSourceEnvelope.data)}`);
  }

  app = launchApp(executable, userData, port);
  const restartedTarget = await waitUntil('window after clean restart', async () => {
    const targets = await CDP.List({ host, port });
    return targets.find((target) => target.type === 'page' && /index\.html/.test(target.url));
  }, 45000);
  sourceClient = await CDP({ host, port, target: restartedTarget });
  const restoredSession = await waitUntil('restored clean session after restart', async () => {
    const snapshot = await evaluate(sourceClient, 'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
    const hasFixture = snapshot?.snapshot?.windows?.some((window) =>
      window.tabs?.some((tab) => tab.url === restartFixtureUrl),
    );
    return hasFixture ? snapshot : undefined;
  }, 30000);
  if (!restoredSession?.snapshot?.windows?.some((window) => window.tabs?.some((tab) => tab.url === restartFixtureUrl))) {
    throw new Error('Clean restart did not restore the confirmed source-profile tab in the browser UI.');
  }

  // A private partition is process-scoped and must be fresh after restart.
  // Reopen the same profile's private window and prove its origin storage and
  // transient download history did not survive the previous session.
  const switchedBackToTarget = await evaluate(sourceClient,
    `window.electronBrowser.switchProfile(${JSON.stringify(targetProfileId)}).then(value => value)`);
  if (!switchedBackToTarget?.success) throw new Error(`Could not reopen the smoke profile after restart: ${JSON.stringify(switchedBackToTarget)}`);
  const restartedProfileResult = await waitUntil('smoke profile after restart', () =>
    findProfileClient((current) => current?.success && current.profile?.id === targetProfileId, new Set([restartedTarget.id])));
  const restartedProfileClient = restartedProfileResult.client;
  const reopenedPrivate = await evaluate(restartedProfileClient,
    'window.electronBrowser.openPrivateWindow().then(value => value)');
  if (!reopenedPrivate?.success) throw new Error(`Could not open a fresh private window after restart: ${JSON.stringify(reopenedPrivate)}`);
  const restartedPrivateResult = await waitUntil('fresh private window after restart', () =>
    findProfileClient((current) => current?.success && current.profile?.id === targetProfileId &&
      typeof current.profile.partition === 'string' && current.profile.partition.startsWith('private:'),
    new Set([restartedTarget.id, restartedProfileResult.target.id])));
  const restartedPrivateClient = restartedPrivateResult.client;
  const freshPrivateProfile = await evaluate(restartedPrivateClient,
    'window.electronBrowser.getCurrentProfile().then(value => value.profile)');
  if (freshPrivateProfile?.partition === originalPrivatePartition) {
    throw new Error('Private partition identifier was reused after app restart.');
  }
  const restartedPrivateUrl = `${fixtureBase}/private-storage-restart-${Date.now()}`;
  const restartedPrivateTab = await evaluate(restartedPrivateClient,
    `window.electronBrowser.createTab(${JSON.stringify(restartedPrivateUrl)}).then(value => value)`);
  if (!restartedPrivateTab?.success) throw new Error('Could not create the post-restart private storage fixture.');
  const restartedPrivateFixture = await waitForFixture(restartedPrivateUrl);
  const restartedPrivatePage = await CDP({ host, port, target: restartedPrivateFixture });
  const privateStorageAfterRestart = await evaluate(restartedPrivatePage,
    `({ localStorage: localStorage.getItem('oyvyo-private-smoke'), cookie: document.cookie })`);
  await restartedPrivatePage.close();
  const freshPrivateDownloads = await evaluate(restartedPrivateClient,
    'window.electronBrowser.queryDownloads().then(value => value)');
  const restartedPersistentDownloads = await evaluate(restartedProfileClient,
    'window.electronBrowser.queryDownloads().then(value => value)');
  if (privateStorageAfterRestart?.localStorage !== null || privateStorageAfterRestart?.cookie?.includes(privateStorageCanary) ||
      !freshPrivateDownloads?.success || freshPrivateDownloads.result?.items?.some((item) => item.filename === activePrivateDownloadName) ||
      !restartedPersistentDownloads?.success || restartedPersistentDownloads.result?.items?.some((item) => item.filename === activePrivateDownloadName)) {
    throw new Error(`Private data survived cleanup/restart: ${JSON.stringify({ privateStorageAfterRestart, freshPrivateDownloads, restartedPersistentDownloads })}`);
  }
  const closeFreshPrivate = await evaluate(restartedPrivateClient,
    'window.electronBrowser.closeWindow().then(value => value)').catch(() => ({ transportClosed: true }));
  if (closeFreshPrivate?.success === false) throw new Error('Could not close the fresh post-restart private window.');
  try { await restartedPrivateClient.close(); } catch { /* private target may have detached during close */ }
  await waitUntil('post-restart private target teardown', async () =>
    !(await CDP.List({ host, port })).some((target) => target.id === restartedPrivateResult.target.id), 10000);
  const restartedTargetClose = await evaluate(restartedProfileClient,
    'window.electronBrowser.closeWindow().then(value => value)').catch(() => ({ transportClosed: true }));
  try { await restartedProfileClient.close(); } catch { /* target may detach during close */ }
  await waitUntil('post-restart target profile window teardown', async () =>
    !(await CDP.List({ host, port })).some((target) => target.id === restartedProfileResult.target.id), 10000);
  if (restartedTargetClose?.success === false) throw new Error('Could not close the post-restart profile window.');

  progress('private-cleanup-verified-after-restart', { newPartition: freshPrivateProfile?.partition !== originalPrivatePartition });
  const restartedSourceSnapshot = await evaluate(sourceClient,
    'window.electronBrowser.getTabDomainSnapshot().then(value => value)');
  if (!restartedSourceSnapshot?.snapshot?.windows?.some((window) =>
    window.tabs?.some((tab) => tab.url === restartFixtureUrl))) {
    throw new Error('Private cleanup after restart disrupted the restored source profile.');
  }
  try { await sourceClient?.close(); } catch { /* close may have detached CDP */ }
  sourceClient = undefined;
  // The first process already proved clean shutdown and restore. Tear down the
  // second disposable process after verifying the restored persistent window;
  // a second quit would add another shutdown cycle to this acceptance.
  await stopApp();
  app = null;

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
    omniboxSuggestionsScopedByProfileAndPartition: true,
    persistentAndPrivateUrlDetailsRedactedFromAppLogs: true,
    tabPreferencesIsolated: true,
    profileClosingPoliciesIsolated: true,
    privateWindowDoesNotReadPersistentTabs: true,
    privateWindowDoesNotReadPersistentHistory: true,
    privateWindowIndicatorVisible: true,
    sitePermissionDecisionsScopedByProfileAndPartition: true,
    independentCameraGrantAndMicrophoneDenyWorkAndRevocationReloadsOnlyOwningPartition: true,
    mediaTrackEndedDuringRevocation,
    mediaLifecycleSignals,
    mediaCaptureTabTeardownVerified,
    mediaCaptureWindowTeardownVerified,
    sitePermissionPromptRoutedToOwnerAndAllowOnceRemainsTransient: true,
    pendingSitePermissionPromptDismissedOnNavigation: true,
    packagedPrintToPdf: Boolean(pdfOutputPath),
    multiDirtyTabClosePreservedCancelledTab,
    downloadsScopedByProfile: true,
    privateDownloadsScopedByPartition: true,
    privateWindowClosedWithoutBlockingPersistentWindows: true,
    privateDownloadContinuedInBackground,
    nativeDownloadDialogWindowCloseRace,
    secondaryProfileWindowClosedWithoutBlockingSourceWindow: true,
    secondaryProfileSnapshotPersistedBeforeTeardown: true,
    installedCleanShutdownAndSessionRestore: true,
    cleanShutdownSnapshotMatchedRestoredUi: true,
    restoredSourceWindowSurvivedPrivateCleanup: true,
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
    if (server) {
      server.closeAllConnections?.();
      await new Promise((resolve) => server.close(resolve));
    }
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch { /* Chromium may still hold files briefly */ }
  });
