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
let mainInspector;
let server;
let client;
let smokeSucceeded = false;
let seededFromEarlierPackage = false;

function launch() {
  mainInspector = undefined;
  const env = { ...process.env, OYVYO_BROWSER_SMOKE_DIAGNOSTICS: '1' };
  for (const key of ['NODE_OPTIONS', 'NODE_PATH', 'OYVYO_AGENT_BIN', 'OYVYO_LLAMA_SERVER', 'OYVYO_ONNXRUNTIME']) delete env[key];
  const child = spawn(path.resolve(executable), [
    ...(!suppliedUserData ? ['--inspect=127.0.0.1:0'] : []),
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
    `--remote-debugging-address=${host}`,
    '--no-first-run',
    '--no-default-browser-check',
  ], { cwd: userData, env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8');
    stream.on('data', chunk => {
      logs.push(chunk);
      const endpoint = /Debugger listening on (ws:\/\/127\.0\.0\.1:\d+\/[\da-f-]+)/i.exec(chunk);
      if (endpoint && !suppliedUserData) mainInspector = endpoint[1];
    });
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
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description || exceptionDetails.text || 'Evaluation failed');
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

async function windowTabs(shell) {
  return evaluate(shell, `(async () => {
    const { tabs, activeTabId } = await window.electronBrowser.getTabList();
    const rows = [...document.querySelectorAll('[role="tab"]')];
    if (!tabs.length || rows.length !== tabs.length || !tabs.some(tab => tab.id === activeTabId) ||
        rows.some((row, i) => (row.getAttribute('aria-selected') === 'true') !== (tabs[i].id === activeTabId)))
      return null;
    return { tabs: tabs.map(({ id, url, isPinned }) => ({ id, url, isPinned })), activeTabId };
  })()`);
}

async function inspectWindows() {
  const states = [];
  const shells = (await targets()).filter(target => target.type === 'page' && target.url.endsWith('/index.html'));
  for (const target of shells) {
    const shell = await CDP({ host, port, target });
    try {
      const state = await windowTabs(shell);
      if (!state) return [];
      states.push(state);
    } finally { await shell.close(); }
  }
  return states.sort((a, b) => a.tabs[0].id.localeCompare(b.tabs[0].id));
}

async function createTabIn(shell, url) {
  const result = await evaluate(shell, `window.electronBrowser.createTab(${JSON.stringify(url)}, { activation: 'foreground' })`);
  assert.equal(result.success, true);
  return result.tabId;
}

async function findOwner(tabId) {
  for (const target of (await targets()).filter(t => t.type === 'page' && t.url.endsWith('/index.html'))) {
    const shell = await CDP({ host, port, target });
    let owns = false;
    try { owns = (await windowTabs(shell))?.tabs.some(tab => tab.id === tabId); }
    finally { if (!owns) await shell.close(); }
    if (owns) return shell;
  }
}

async function quitAllWindows(shell) {
  if (process.platform === 'darwin') {
    const { execFileSync } = require('node:child_process');
    const result = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e',
      `ObjC.import('AppKit'); $.NSRunningApplication.runningApplicationWithProcessIdentifier(${app.pid}).terminate`],
    { encoding: 'utf8' }).trim();
    assert.equal(result, 'true', 'macOS refused the quit request for the smoke process');
  } else {
    await shell.Browser.close().catch(() => {});
  }
  await waitForAppExit(app, 'multi-window quit');
  await shell.close().catch(() => {});
  client = undefined;
  app = null;
}

async function closeSelectedViaInterface(shell, tabId) {
  assert.equal((await evaluate(shell, `window.electronBrowser.switchTab(${JSON.stringify(tabId)})`)).success, true);
  await waitUntil('selected tab close button', async () => evaluate(shell, `(async () => {
    const { tabs, activeTabId } = await window.electronBrowser.getTabList();
    const rows = [...document.querySelectorAll('[role="tab"]')];
    const selected = rows[tabs.findIndex(tab => tab.id === activeTabId)];
    if (activeTabId !== ${JSON.stringify(tabId)} || selected?.getAttribute('aria-selected') !== 'true') return false;
    const button = selected.querySelector('.tab-close-btn');
    if (!button) return false;
    button.click();
    return true;
  })()`));
  await waitUntil('tab removed from window', async () => {
    const state = await windowTabs(shell);
    return state && !state.tabs.some(tab => tab.id === tabId);
  });
}

async function seedClosedPair(shell, base) {
  const urls = [base + '/first', base + '/second'];
  for (const url of urls) {
    const id = await createTabIn(shell, url);
    await waitForFixture(url);
    await closeSelectedViaInterface(shell, id);
  }
  return urls.reverse();
}

// The inspector is enabled only in the process we launch with a disposable
// profile. Send through Electron's focused WebContents and its real input hooks.
async function sendFocusedShortcut(shell, pageUrl) {
  const { tabs, activeTabId } = await evaluate(shell, 'window.electronBrowser.getTabList()');
  const owner = tabs.find(tab => tab.id === activeTabId)?.windowId;
  assert.match(owner, /^window-\d+$/);
  const id = Number(owner.slice('window-'.length));
  const inspector = await CDP({ target: await waitUntil('test process inspector', () => mainInspector), local: true });
  try {
    const result = await evaluate(inspector, `(async () => {
      const { BrowserWindow, app, webContents } = process.mainModule.require('electron');
      const win = BrowserWindow.fromId(${id});
      const contents = ${pageUrl ? `win.contentView.children.find(view => view.webContents?.getURL() === ${JSON.stringify(pageUrl)})?.webContents` : 'win.webContents'};
      if (!contents) throw new Error('Missing input surface');
      app.focus({ steal: true });
      win.show();
      win.focus();
      const until = Date.now() + 3000;
      do {
        contents.focus();
        await new Promise(resolve => setTimeout(resolve, 25));
        if (win.isFocused() && contents.isFocused() && await contents.executeJavaScript('document.hasFocus()')) break;
      } while (Date.now() < until);
      if (!win.isFocused() || !contents.isFocused() || !await contents.executeJavaScript('document.hasFocus()')) {
        throw new Error('Fixture focus failed: window=' + win.isFocused() + ', contents=' + contents.isFocused() +
          ', surface=' + contents.getType() + ', requested=' + contents.id + ', focused=' + webContents.getFocusedWebContents()?.id);
      }
      if (contents === win.webContents) {
        const focused = await contents.executeJavaScript("(() => { const input = document.querySelector('.omnibox-input'); input?.focus(); return !!input && document.activeElement === input; })()");
        if (!focused) throw new Error('Address bar did not receive focus');
      }
      const modifiers = [process.platform === 'darwin' ? 'meta' : 'control', 'shift'];
      const received = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Electron did not deliver the shortcut')), 3000);
        contents.once('before-input-event', (_event, input) => {
          clearTimeout(timer);
          resolve(input.type === 'keyDown' && input.key.toLowerCase() === 't' && input.shift &&
            (process.platform === 'darwin' ? input.meta : input.control));
        });
      });
      contents.sendInputEvent({ type: 'keyDown', keyCode: 'T', modifiers });
      contents.sendInputEvent({ type: 'keyUp', keyCode: 'T', modifiers });
      return await received;
    })()`);
    assert.equal(result, true);
  } finally { await inspector.close(); }
}

async function verifyReopenPair(shell, urls, pageUrl) {
  const proof = [];
  for (const [index, url] of urls.entries()) {
    const before = await windowTabs(shell);
    assert.ok(before);
    await sendFocusedShortcut(shell, index === 0 ? pageUrl : undefined);
    const after = await waitUntil('native shortcut reopens ' + url, async () => {
      const state = await windowTabs(shell);
      if (!state || state.tabs.length !== before.tabs.length + 1) return null;
      if (state.tabs.filter(tab => tab.url === url).length !== 1 ||
          state.tabs.find(tab => tab.id === state.activeTabId)?.url !== url) return null;
      return state;
    }, 8000);
    proof.push({ focus: index === 0 ? 'web page' : 'address bar', url, active: after.activeTabId, tabCount: after.tabs.length });
  }
  return proof;
}

async function exerciseMultiWindowRestore(marker) {
  const secondaryId = await createTabIn(client, marker + '/secondary');
  assert.equal((await evaluate(client, `window.electronBrowser.openTabInNewWindow(${JSON.stringify(secondaryId)})`)).success, true);
  const second = await waitUntil('secondary shell', () => findOwner(secondaryId));
  await createTabIn(second, marker + '/duplicate');
  await createTabIn(second, marker + '/duplicate');
  const nativeProof = [];
  let pendingUrls;
  {
    const urls = await seedClosedPair(second, marker + '/before-restart');
    await evaluate(second, `window.electronBrowser.switchTab(${JSON.stringify(secondaryId)})`);
    nativeProof.push(await verifyReopenPair(second, urls, marker + '/secondary'));
    pendingUrls = await seedClosedPair(second, marker + '/across-restart');
    await evaluate(second, `window.electronBrowser.switchTab(${JSON.stringify(secondaryId)})`);
  }
  await second.close();
  const blankId = await createTabIn(client, 'oyvyo://newtab');
  assert.equal((await evaluate(client, `window.electronBrowser.openTabInNewWindow(${JSON.stringify(blankId)})`)).success, true);
  const blank = await waitUntil('new-tab shell', () => findOwner(blankId));
  await createTabIn(blank, 'oyvyo://newtab');
  await blank.close();
  const cycles = [];
  for (let cycle = 1; cycle <= 2; cycle++) {
    const before = await waitUntil('three visible tab strips', async () => {
      const states = await inspectWindows();
      return states.length === 3 && states.some(win => win.tabs.filter(tab => tab.url.startsWith('oyvyo://newtab')).length >= 2) && states;
    });
    await quitAllWindows(client);
    app = launch();
    const after = await waitUntil('complete restored tab strips', async () => {
      const states = await inspectWindows();
      assert.deepEqual(states, before);
      return states;
    }, 45000);
    cycles.push({ cycle, before, after });
    client = await waitUntil('restored secondary shell', () => findOwner(secondaryId));
    if (cycle === 1) {
      if (pendingUrls) nativeProof.push(await verifyReopenPair(client, pendingUrls, marker + '/secondary'));
      await createTabIn(client, marker + '/after-first-restore');
    }
  }
  return { cycles, nativeProof };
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
  // Cross-version fixtures may start on an older build with a different default.
  const startupSettings = await evaluate(client, suppliedUserData
    ? "window.electronBrowser.updateBrowserSettings({ startup: { mode: 'restore' } })"
    : 'window.electronBrowser.getBrowserSettings()');
  assert.equal(startupSettings?.settings?.startup?.mode, 'restore', 'session restore must be active on launch');
  const initialTabs = await waitUntil('initial startup selection', async () => {
    const state = await windowTabs(client);
    return state?.tabs.some(tab => tab.id === state.activeTabId) && state;
  });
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

  const selectedUrl = suppliedUserData ? fixtureUrl : fixtureUrl + '/ordinary-tab';
  if (!suppliedUserData) {
    await createTabIn(client, selectedUrl);
    await waitForFixture(selectedUrl);
  }
  await waitUntil('fixture selected before quit', async () => {
    const state = await windowTabs(client);
    return state?.tabs.find(tab => tab.id === state.activeTabId)?.url === selectedUrl;
  });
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
  assert.equal(savedWindow.tabs[savedWindow.activeTabIndex].url, selectedUrl, 'shutdown snapshot lost the selected tab');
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
  assert.equal(restoredActiveTab?.url, selectedUrl, 'restart did not restore the previously selected tab');
  assert.equal(restoredActiveTab?.pinned, Boolean(suppliedUserData), 'restart changed the selected tab’s pinned state');
  const restoredBookmark = await evaluate(client,
    `window.electronBrowser.findBookmarkByUrl(${JSON.stringify(fixtureUrl)}).then(value => value)`);
  assert.equal(restoredBookmark?.success, true, 'bookmark lookup failed after package restart');
  assert.equal(restoredBookmark?.isBookmarked, true, 'normal-profile bookmark was lost across package restart');
  assert.equal(restoredBookmark?.bookmark?.title, bookmarkTitle, 'normal-profile bookmark metadata changed across package restart');

  // Supplied profiles are also used for cross-version continuity checks.
  // Create the multi-window fixture only in our own disposable profile.
  const cycles = suppliedUserData ? undefined : await exerciseMultiWindowRestore(fixtureUrl);
  const report = {
    status: 'passed',
    cleanExit: snapshot.cleanExit,
    sessionEndEvents: sessionEndEventsBefore + 1,
    seededFromEarlierPackage,
    restoredPinnedTab: true,
    restoredBookmark: true,
    platform: process.platform, architecture: process.arch,
    browserVersion: (await client.Browser.getVersion()).product,
    cycles: cycles?.cycles, nativeShortcut: cycles?.nativeProof,
  };

  if (cycles) {
    await quitAllWindows(client);
  } else {
    await closeClientWindow(client);
    try { await client.close(); } catch { /* expected on close */ }
    client = undefined;
    await waitForAppExit(app, 'restarted packaged process');
    app = null;
  }
  smokeSucceeded = true;
  console.log(JSON.stringify(report, null, 2));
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
