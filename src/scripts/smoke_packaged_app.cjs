/* eslint-disable @typescript-eslint/no-var-requires */
// Launch the real packaged app with a restricted PATH, then navigate through
// the visible omnibox using Chromium's test-only remote debugging endpoint.
const { spawn } = require("node:child_process");
const http = require("node:http");
const path = require("node:path");
const os = require("node:os");
const fs = require("node:fs/promises");
const assert = require("node:assert/strict");
const CDP = require("chrome-remote-interface");

const [appExecutable, userDataDir] = process.argv.slice(2);
if (!appExecutable || !userDataDir) {
  console.error(
    "Usage: node smoke_packaged_app.cjs <packaged-app-executable> <isolated-user-data-dir>"
  );
  process.exit(2);
}

const executable = path.resolve(appExecutable);
const profile = path.resolve(userDataDir);
const host = "127.0.0.1";
const port = Number(process.env.OYVYO_SMOKE_CDP_PORT || 19336);
const marker = `oyvyo packaged navigation ${process.pid}`;
const fixture = `<!doctype html><title>${marker}</title><h1>${marker}</h1>`;
const logs = [];
const report = {
  schemaVersion: 1,
  platform: process.platform,
  arch: process.arch,
  appExecutable: path.basename(executable),
  status: "running",
  pathRestricted: true,
  startedAt: new Date().toISOString()
};
let appProcess;
let cdpClient;
let fixtureServer;
let appStartedAt;
let browserUiAt;
let browserNavigationAt;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitUntil = async (label, check, timeoutMs) => {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ""}`);
};

function cleanEnvironment() {
  const env = { ...process.env };
  if (process.platform === "win32") {
    env.PATH = `${env.SystemRoot || "C:\\Windows"}\\System32`;
    delete env.NODE_PATH;
  } else {
    env.PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
    delete env.NODE_PATH;
  }
  delete env.NODE_OPTIONS;
  delete env.OYVYO_AGENT_BIN;
  delete env.OYVYO_LLAMA_SERVER;
  delete env.OYVYO_ONNXRUNTIME;
  return env;
}

async function stopApp() {
  if (!appProcess || appProcess.exitCode !== null) return;
  appProcess.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => appProcess.once("exit", resolve)), delay(10000)]);
  if (appProcess.exitCode === null) appProcess.kill("SIGKILL");
}

async function main() {
  await new Promise((resolve, reject) => {
    fixtureServer = http.createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      response.end(fixture);
    });
    fixtureServer.once("error", reject);
    fixtureServer.listen(0, host, resolve);
  });

  appProcess = spawn(
    executable,
    [
      `--user-data-dir=${profile}`,
      `--remote-debugging-port=${port}`,
      `--remote-debugging-address=${host}`,
      "--no-first-run",
      "--no-default-browser-check"
    ],
    {
      cwd: os.tmpdir(),
      env: cleanEnvironment(),
      stdio: ["ignore", "pipe", "pipe"]
    }
  );
  appStartedAt = Date.now();
  for (const stream of [appProcess.stdout, appProcess.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      logs.push(chunk);
      if (logs.join("").length > 50000) logs.splice(0, logs.length - 1);
    });
  }

  const uiTarget = await waitUntil(
    "packaged browser UI",
    async () => {
      if (appProcess.exitCode !== null) throw new Error(`app exited with ${appProcess.exitCode}`);
      const targets = await CDP.List({ host, port });
      return targets.find((target) => target.type === "page" && /index\.html/.test(target.url));
    },
    45000
  );
  browserUiAt = Date.now();
  report.browserUiMs = browserUiAt - appStartedAt;

  const fixturePort = fixtureServer.address().port;
  const fixtureUrl = `http://${host}:${fixturePort}/`;
  cdpClient = await CDP({ host, port, target: uiTarget });
  await waitUntil('rendered omnibox and preload bridge', async () => {
    const { result } = await cdpClient.Runtime.evaluate({
      expression: `Boolean(document.querySelector('.omnibox-input') && window.electronBrowser?.createTab)`,
      returnByValue: true
    });
    return result.value === true;
  }, 30000);
  await cdpClient.Runtime.evaluate({
    expression: `(() => { const input = document.querySelector('.omnibox-input'); input.focus(); input.select(); })()`
  });
  await cdpClient.Input.insertText({ text: fixtureUrl });
  await cdpClient.Input.dispatchKeyEvent({
    type: "keyDown",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13
  });
  await cdpClient.Input.dispatchKeyEvent({
    type: "keyUp",
    key: "Enter",
    code: "Enter",
    windowsVirtualKeyCode: 13
  });

  const fixtureTarget = await waitUntil(
    "navigation from the packaged omnibox",
    async () => {
      const targets = await CDP.List({ host, port });
      return targets.find((target) => target.type === "page" && target.url === fixtureUrl);
    },
    30000
  );
  const fixtureClient = await CDP({ host, port, target: fixtureTarget });
  try {
    await waitUntil(
      "fixture page title",
      async () => {
        const { result } = await fixtureClient.Runtime.evaluate({
          expression: "document.title",
          returnByValue: true
        });
        return result.value === marker;
      },
      10000
    );
  } finally {
    await fixtureClient.close();
  }

  browserNavigationAt = Date.now();
  const browserNavigationMs = browserNavigationAt - appStartedAt;
  report.browserNavigationMs = browserNavigationMs;
  console.log(
    `PACKAGED_APP_NAVIGATION_OK ${JSON.stringify({ browserUiMs: browserUiAt - appStartedAt, browserNavigationMs, fixtureUrl })}`
  );

  await cdpClient.Runtime.evaluate({
    expression: `document.querySelector('button[title^="Configurações"]')?.click()`
  });
  const disabledState = await waitUntil(
    "settings UI and disabled embedded model controls",
    async () => {
      const { result } = await cdpClient.Runtime.evaluate({
        expression: `Promise.all([
          window.electronBrowser.getEmbeddedModelStatus('qwen2.5-0.5b'),
          window.electronBrowser.getEmbeddedModelStatus('showui-2b'),
          window.electronBrowser.downloadEmbeddedModel('qwen2.5-0.5b'),
          window.electronBrowser.downloadEmbeddedModel('showui-2b'),
          window.electronBrowser.prepareLaya(),
          window.electronBrowser.getLayaStatus()
        ]).then(results => ({
          results,
          settingsOpen: Boolean(document.querySelector('.settings-modal-overlay.active')),
          settingsText: document.querySelector('.settings-modal-overlay.active')?.innerText || ''
        }))`,
        returnByValue: true, awaitPromise: true
      });
      return result.value?.settingsOpen ? result.value : undefined;
    }, 30000
  );
  const [qwen, showui, qwenDownload, showuiDownload, layaPrepare, layaStatus] = disabledState.results;
  assert.equal(qwen.status, 'unavailable'); assert.equal(showui.status, 'unavailable');
  assert.equal(qwenDownload.error, 'EMBEDDED_MODELS_DISABLED'); assert.equal(showuiDownload.error, 'EMBEDDED_MODELS_DISABLED');
  assert.equal(layaPrepare.error, 'Laya is disabled'); assert.equal(layaStatus.state, 'unavailable');
  assert.ok(!disabledState.settingsText.includes('Baixar Modelo Visual'));
  assert.ok(!disabledState.settingsText.includes('Baixar Modelo de Raciocínio'));
  report.embeddedModelsDisabled = true;
  report.disabledStatus = { qwen: qwen.status, showui: showui.status, laya: layaStatus.state };
  report.externalProviderTested = false;
  report.status = "passed";
  console.log(`PACKAGED_APP_EMBEDDED_DISABLED ${JSON.stringify(report.disabledStatus)}`);
}

main()
  .catch((error) => {
    report.status = "failed";
    report.error = error instanceof Error ? error.message : String(error);
    console.error(error.stack || error);
    console.error("--- packaged app output (tail) ---");
    console.error(logs.join("").slice(-12000));
    process.exitCode = 1;
  })
  .finally(async () => {
    await cdpClient?.Browser.close().catch(() => {});
    await cdpClient?.close().catch(() => {});
    if (fixtureServer?.listening) await new Promise((resolve) => fixtureServer.close(resolve));
    await stopApp();
    if (process.env.OYVYO_SMOKE_REPORT_PATH) {
      const reportPath = path.resolve(process.env.OYVYO_SMOKE_REPORT_PATH);
      await fs.mkdir(path.dirname(reportPath), { recursive: true });
      await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
      console.log(`PACKAGED_APP_REPORT ${reportPath}`);
    }
  });
