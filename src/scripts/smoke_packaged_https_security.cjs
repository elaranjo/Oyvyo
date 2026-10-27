/* eslint-disable @typescript-eslint/no-var-requires */
// Verify a trusted local HTTPS fixture and the browser's in-app popup policy
// against the real packaged app, using an isolated profile and CDP.
const { spawn } = require("node:child_process");
const https = require("node:https");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const CDP = require("chrome-remote-interface");

const executable = process.argv[2] || defaultExecutable();
if (!executable) {
  console.error("Usage: node smoke_packaged_https_security.cjs <packaged-app-executable>");
  process.exit(2);
}

const host = "127.0.0.1";
const cdpPort = Number(process.env.OYVYO_HTTPS_CDP_PORT || 19339);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "oyvyo-https-smoke-"));
const fixtureDir = path.resolve(__dirname, "../../.github/fixtures/https");
const fixtureKey = fs.readFileSync(path.join(fixtureDir, "test-ca.key"));
const fixtureCert = fs.readFileSync(path.join(fixtureDir, "test-ca.crt"));
const marker = `oyvyo trusted https fixture ${process.pid}`;
const popupMarker = `oyvyo trusted popup fixture ${process.pid}`;
const requests = [];
const logs = [];
let fixtureServer;
let app;
let uiClient;
let fixtureClient;
let popupClient;
let lastTargets = [];

function defaultExecutable() {
  if (process.platform === "darwin")
    return path.resolve("release/mac-arm64/Oyvyo.app/Contents/MacOS/Oyvyo");
  if (process.platform === "win32") return path.resolve("release/win-unpacked/Oyvyo.exe");
  return path.resolve("release/linux-unpacked/oyvyo");
}

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitUntil(label, check, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    if (app?.exitCode !== null && app?.exitCode !== undefined)
      throw new Error(`Packaged app exited with ${app.exitCode}: ${logs.join("")}`);
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ""}; targets=${JSON.stringify(lastTargets)}; appLog=${logs.join("").slice(-4000)}`);
}

function secureState(client) {
  return client.Runtime.evaluate({
    expression: `({ title: document.title, protocol: location.protocol, secure: window.isSecureContext })`,
    returnByValue: true
  }).then(({ result }) => result.value);
}

async function stopApp() {
  if (!app || app.exitCode !== null) return;
  app.kill("SIGTERM");
  await Promise.race([new Promise((resolve) => app.once("exit", resolve)), delay(5000)]);
  if (app.exitCode === null) app.kill("SIGKILL");
}

async function main() {
  const appPath = path.resolve(executable);
  if (!fs.existsSync(appPath)) throw new Error(`Packaged app executable not found: ${appPath}`);

  await new Promise((resolve, reject) => {
    fixtureServer = https.createServer(
      { key: fixtureKey, cert: fixtureCert },
      (request, response) => {
        requests.push(request.url);
        response.writeHead(200, { "content-type": "text/html; charset=utf-8" });
        if (request.url === "/popup") {
          response.end(`<!doctype html><title>${popupMarker}</title><h1>${popupMarker}</h1>`);
        } else {
          response.end(`<!doctype html><title>${marker}</title><h1>${marker}</h1>`);
        }
      }
    );
    fixtureServer.once("error", reject);
    fixtureServer.listen(0, host, resolve);
  });

  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.NODE_PATH;
  delete env.OYVYO_AGENT_BIN;
  delete env.OYVYO_LLAMA_SERVER;
  delete env.OYVYO_ONNXRUNTIME;

  app = spawn(
    appPath,
    [
      `--user-data-dir=${userData}`,
      `--remote-debugging-port=${cdpPort}`,
      `--remote-debugging-address=${host}`,
      "--no-first-run",
      "--no-default-browser-check"
    ],
    { cwd: os.tmpdir(), env, stdio: ["ignore", "pipe", "pipe"] }
  );
  for (const stream of [app.stdout, app.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      logs.push(chunk);
      if (logs.join("").length > 20000) logs.splice(0, logs.length - 1);
    });
  }

  const uiTarget = await waitUntil(
    "packaged browser UI",
    async () => {
      const targets = await CDP.List({ host, port: cdpPort });
      return targets.find((target) => target.type === "page" && /index\.html/.test(target.url));
    },
    45000
  );
  uiClient = await CDP({ host, port: cdpPort, target: uiTarget });
  await waitUntil(
    "the packaged preload bridge",
    async () => {
      const { result } = await uiClient.Runtime.evaluate({
        expression: `({ readyState: document.readyState, createTab: typeof window.electronBrowser?.createTab })`,
        returnByValue: true
      });
      if (result.value?.readyState !== "complete" || result.value.createTab !== "function")
        throw new Error(`Preload bridge is not ready: ${JSON.stringify(result.value)}`);
      return result.value;
    },
    15000
  );

  const port = fixtureServer.address().port;
  const fixtureUrl = `https://${host}:${port}/`;
  const createdTab = await uiClient.Runtime.evaluate({
    expression: `window.electronBrowser.createTab(${JSON.stringify(fixtureUrl)})`,
    awaitPromise: true,
    returnByValue: true
  });
  const tabCreationResult = createdTab.result.value;
  if (!tabCreationResult?.success)
    throw new Error(
      `Could not create fixture tab in the packaged app: ${JSON.stringify(createdTab)}`
    );

  const fixtureTarget = await waitUntil(
    "the trusted HTTPS fixture in a browser tab",
    async () => {
      lastTargets = await CDP.List({ host, port: cdpPort });
      return lastTargets.find((target) => target.type === "page" && target.url === fixtureUrl);
    },
    30000
  );
  fixtureClient = await CDP({ host, port: cdpPort, target: fixtureTarget });
  const fixtureState = await waitUntil(
    "secure HTTPS fixture content",
    async () => {
      const state = await secureState(fixtureClient);
      return state.title === marker ? state : undefined;
    },
    15000
  );
  if (fixtureState.protocol !== "https:" || fixtureState.secure !== true)
    throw new Error(`Fixture did not run in a secure context: ${JSON.stringify(fixtureState)}`);

  const popupUrl = `https://${host}:${port}/popup`;
  await fixtureClient.Runtime.evaluate({
    expression: `window.open(${JSON.stringify(popupUrl)}, '_blank')`,
    userGesture: true,
    returnByValue: true
  });
  const popupTarget = await waitUntil(
    "the popup URL opened in a browser tab",
    async () => {
      const targets = await CDP.List({ host, port: cdpPort });
      return targets.find((target) => target.type === "page" && target.url === popupUrl);
    },
    15000
  );
  popupClient = await CDP({ host, port: cdpPort, target: popupTarget });
  const popupState = await waitUntil(
    "secure popup content",
    async () => {
      const state = await secureState(popupClient);
      return state.title === popupMarker ? state : undefined;
    },
    10000
  );
  if (popupState.protocol !== "https:" || popupState.secure !== true)
    throw new Error(`Popup did not retain the secure HTTPS context: ${JSON.stringify(popupState)}`);
  if (!requests.includes("/") || !requests.includes("/popup"))
    throw new Error(`HTTPS fixture did not serve both routes: ${JSON.stringify(requests)}`);

  const screenshotPath = process.env.OYVYO_HTTPS_SMOKE_SCREENSHOT;
  if (screenshotPath) {
    fs.mkdirSync(path.dirname(path.resolve(screenshotPath)), { recursive: true });
    const screenshot = await uiClient.Page.captureScreenshot({ format: "png" });
    fs.writeFileSync(path.resolve(screenshotPath), Buffer.from(screenshot.data, "base64"));
  }

  console.log(
    JSON.stringify(
      {
        status: "passed",
        platform: process.platform,
        userDataIsolated: true,
        fixtureTabId: tabCreationResult.tabId,
        httpsFixture: fixtureState,
        popup: popupState,
        requests
      },
      null,
      2
    )
  );
}

main()
  .catch((error) => {
    console.error(`Packaged HTTPS security smoke failed: ${error.stack || error}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const client of [popupClient, fixtureClient, uiClient]) {
      try {
        await client?.close();
      } catch {
        // The app may have exited before CDP disconnected.
      }
    }
    await stopApp();
    fixtureServer?.close();
    try {
      fs.rmSync(userData, { recursive: true, force: true });
    } catch {
      // Chromium can keep temporary files open for a short time after exit.
    }
  });
