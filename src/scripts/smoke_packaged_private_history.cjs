/* eslint-disable @typescript-eslint/no-var-requires */
// Verify that an installed private window cannot read, delete, or clear the
// persistent profile's browser history.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");
const CDP = require("chrome-remote-interface");

const executable = process.argv[2] || defaultExecutable();
if (!executable) {
  console.error("Usage: node smoke_packaged_private_history.cjs <packaged-app-executable>");
  process.exit(2);
}

function defaultExecutable() {
  if (process.platform === "darwin") return path.resolve("release/mac-arm64/Oyvyo.app/Contents/MacOS/Oyvyo");
  if (process.platform === "win32") return path.resolve("release/win-unpacked/Oyvyo.exe");
  return path.resolve("release/linux-unpacked/oyvyo");
}

const host = "127.0.0.1";
const port = Number(process.env.OYVYO_PRIVATE_HISTORY_CDP_PORT || 19339);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "oyvyo-private-history-smoke-"));
const logs = [];
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let app;
let server;
let client;
let fixtureRequestCount = 0;
let lastPersistentHistoryCheck;
let fixtureTabId;
let lastTabListCheck;
let lastPageTargetUrls;

async function waitUntil(label, check, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    if (app?.exitCode !== null && app?.exitCode !== undefined)
      throw new Error(`Packaged app exited with ${app.exitCode}: ${logs.join("")}`);
    await delay(250);
  }
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ""}`);
}

async function evaluate(targetClient, expression) {
  const { result, exceptionDetails } = await targetClient.Runtime.evaluate({
    expression,
    awaitPromise: true,
    returnByValue: true
  });
  if (exceptionDetails) throw new Error(`Renderer evaluation failed: ${exceptionDetails.text}`);
  return result.value;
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
  server = http.createServer((_request, response) => {
    fixtureRequestCount += 1;
    response.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
    response.end("<!doctype html><title>Oyvyo private history fixture</title><main>local fixture</main>");
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, host, resolve);
  });
  const fixtureUrl = `http://${host}:${server.address().port}/private-history-${Date.now()}`;

  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  delete env.NODE_PATH;
  delete env.OYVYO_AGENT_BIN;
  delete env.OYVYO_LLAMA_SERVER;
  delete env.OYVYO_ONNXRUNTIME;
  app = spawn(appPath, [
    `--user-data-dir=${userData}`,
    `--remote-debugging-port=${port}`,
    `--remote-debugging-address=${host}`,
    "--no-first-run",
    "--no-default-browser-check"
  ], { cwd: os.tmpdir(), env, stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [app.stdout, app.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      logs.push(chunk);
      if (logs.join("").length > 20000) logs.splice(0, logs.length - 1);
    });
  }

  const initialTarget = await waitUntil("packaged app renderer", async () => {
    const targets = await CDP.List({ host, port });
    return targets.find((item) => item.type === "page" && /index\.html/.test(item.url));
  }, 45000);
  client = await CDP({ host, port, target: initialTarget });
  await waitUntil("preload history API", async () =>
    evaluate(client, "typeof window.electronBrowser?.queryHistory === 'function'")
  );

  const created = await evaluate(client, `window.electronBrowser.createTab(${JSON.stringify(fixtureUrl)}).then(value => value)`);
  if (!created?.success) throw new Error(`Could not create persistent fixture tab: ${JSON.stringify(created)}`);
  fixtureTabId = created.tabId;
  await waitUntil("fixture navigation commit", async () => {
    const targets = await CDP.List({ host, port });
    return targets.find((item) => item.type === "page" && item.url === fixtureUrl);
  });
  const persistentHistory = await waitUntil("persistent fixture history", async () => {
    const value = await evaluate(client, "window.electronBrowser.queryHistory({ limit: 100 }).then(value => value)");
    lastPersistentHistoryCheck = value;
    lastTabListCheck = await evaluate(client, 'window.electronBrowser.getTabList().then(value => value)');
    lastPageTargetUrls = (await CDP.List({ host, port })).filter((item) => item.type === 'page').map((item) => item.url);
    return value?.success && value.result?.items?.some((item) => item.url === fixtureUrl) ? value.result : undefined;
  });

  const opened = await evaluate(client, "window.electronBrowser.openPrivateWindow().then(value => value)");
  if (!opened?.success) throw new Error(`Could not open packaged private window: ${JSON.stringify(opened)}`);
  const privateTarget = await waitUntil("private renderer", async () => {
    const targets = await CDP.List({ host, port });
    const candidates = targets.filter((item) => item.type === "page" && /index\.html/.test(item.url) && item.id !== initialTarget.id);
    for (const target of candidates) {
      let candidate;
      try {
        candidate = await CDP({ host, port, target });
        const ready = await evaluate(candidate, "typeof window.electronBrowser?.queryHistory === 'function'");
        if (ready) return { target, candidate };
      } catch {
        await candidate?.close();
      }
      await candidate?.close();
    }
    return undefined;
  });

  const privateHistory = await evaluate(privateTarget.candidate,
    "window.electronBrowser.queryHistory({ limit: 100 }).then(value => value)");
  if (!privateHistory?.success || privateHistory.result?.totalCount !== 0 || privateHistory.result?.items?.length !== 0)
    throw new Error(`Private window exposed history: ${JSON.stringify(privateHistory)}`);
  const privateDelete = await evaluate(privateTarget.candidate,
    `window.electronBrowser.deleteHistoryItem(${JSON.stringify(fixtureUrl)}).then(value => value)`);
  const privateClear = await evaluate(privateTarget.candidate,
    "window.electronBrowser.clearAllHistory(true).then(value => value)");
  if (privateDelete?.success !== false || privateClear?.success !== false)
    throw new Error(`Private window could mutate history: ${JSON.stringify({ privateDelete, privateClear })}`);

  const persistentAfter = await evaluate(client,
    "window.electronBrowser.queryHistory({ limit: 100 }).then(value => value)");
  const fixtureStillPresent = persistentAfter?.success &&
    persistentAfter.result?.items?.some((item) => item.url === fixtureUrl);
  if (!fixtureStillPresent)
    throw new Error(`Persistent history fixture was changed by private window: ${JSON.stringify({ persistentHistory, persistentAfter })}`);

  console.log(JSON.stringify({
    status: "passed",
    platform: process.platform,
    userDataIsolated: true,
    persistentFixtureRecorded: true,
    privateHistoryCount: privateHistory.result.totalCount,
    privateDeleteDenied: true,
    privateClearDenied: true,
    persistentHistoryPreserved: true
  }, null, 2));
  await privateTarget.candidate.close();
}

main()
  .catch((error) => {
    console.error(`Packaged private history smoke failed: ${error.stack || error}\nFixture tab id: ${fixtureTabId}\nFixture requests: ${fixtureRequestCount}\nLast persistent history query: ${JSON.stringify(lastPersistentHistoryCheck)}\nLast tab list: ${JSON.stringify(lastTabListCheck)}\nPage target URLs: ${JSON.stringify(lastPageTargetUrls)}\nApp log tail:\n${logs.join("").slice(-12000)}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    try { await client?.close(); } catch { /* app may have exited */ }
    await stopApp();
    if (server) await new Promise((resolve) => server.close(resolve));
    try { fs.rmSync(userData, { recursive: true, force: true }); } catch { /* Chromium may still hold files briefly */ }
  });
