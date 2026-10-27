/* eslint-disable @typescript-eslint/no-var-requires */
// Launch the packaged app with an isolated profile and assert that its
// production React tab bar occupies visible screen space.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const CDP = require("chrome-remote-interface");

const executable = process.argv[2] || defaultExecutable();
if (!executable) {
  console.error("Usage: node smoke_packaged_tab_bar.cjs <packaged-app-executable>");
  process.exit(2);
}

const host = "127.0.0.1";
const port = Number(process.env.OYVYO_TABBAR_CDP_PORT || 19338);
const userData = fs.mkdtempSync(path.join(os.tmpdir(), "oyvyo-tabbar-smoke-"));
const logs = [];
let app;
let client;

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
  throw new Error(`Timed out waiting for ${label}${lastError ? `: ${lastError.message}` : ""}`);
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
      `--remote-debugging-port=${port}`,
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

  const target = await waitUntil(
    "packaged browser UI",
    async () => {
      const targets = await CDP.List({ host, port });
      return targets.find((item) => item.type === "page" && /index\.html/.test(item.url));
    },
    45000
  );
  client = await CDP({ host, port, target });
  const browserVersion = await client.Browser.getVersion();

  let tabBar = await waitUntil(
    "production tab list",
    async () => {
      const { result } = await client.Runtime.evaluate({
        expression: `(() => {
          const list = document.querySelector('.tabs-list');
          const style = list ? getComputedStyle(list) : null;
          const bounds = list?.getBoundingClientRect();
          const tabs = [...document.querySelectorAll('.tab-item')];
          const addButton = list?.querySelector('.tab-item-new-btn');
          const addButtonStyle = addButton ? getComputedStyle(addButton) : null;
          const addButtonBounds = addButton?.getBoundingClientRect();
          return {
            readyState: document.readyState,
            title: document.title,
            listPresent: Boolean(list),
            display: style?.display,
            visibility: style?.visibility,
            opacity: style?.opacity,
            width: bounds?.width,
            height: bounds?.height,
            tabCount: tabs.length,
            titles: tabs.map(tab => tab.querySelector('.tab-title')?.textContent?.trim() || ''),
            bridgePresent: Boolean(window.electronBrowser),
            createTabAvailable: typeof window.electronBrowser?.createTab === 'function',
            addButtonVisible: Boolean(
              addButton &&
              addButtonStyle?.display !== 'none' &&
              addButtonStyle?.visibility !== 'hidden' &&
              Number(addButtonStyle?.opacity) !== 0 &&
              addButtonBounds?.width > 0 &&
              addButtonBounds?.height > 0
            ),
            bodyText: document.body?.innerText?.slice(0, 500)
          };
        })()`,
        returnByValue: true
      });
      const value = result.value;
      if (value?.readyState !== "complete" || !value.listPresent)
        throw new Error(`Renderer has not mounted the tab list yet: ${JSON.stringify(value)}`);
      return value;
    },
    15000
  );
  if (!tabBar.bridgePresent || !tabBar.createTabAvailable)
    throw new Error(`Packaged preload bridge is missing: ${JSON.stringify(tabBar)}`);
  if (tabBar.tabCount === 0) {
    const createdTab = await client.Runtime.evaluate({
      expression: `window.electronBrowser.createTab().then(result => result)`,
      awaitPromise: true,
      returnByValue: true
    });
    if (!createdTab.result.value?.success)
      throw new Error(`The packaged preload could not create a tab: ${JSON.stringify(createdTab)}`);
    const tabTitles = await waitUntil(
      "the first visible tab item",
      async () => {
        const { result } = await client.Runtime.evaluate({
          expression: `[...document.querySelectorAll('.tab-item')].map(tab => tab.querySelector('.tab-title')?.textContent?.trim() || '')`,
          returnByValue: true
        });
        return result.value.length ? result.value : undefined;
      },
      15000
    );
    tabBar.tabCount = tabTitles.length;
    tabBar.titles = tabTitles;
  }
  const screenshotPath = path.resolve(
    process.env.OYVYO_TABBAR_SCREENSHOT || path.join(os.tmpdir(), "oyvyo-packaged-tab-bar.png")
  );
  fs.mkdirSync(path.dirname(screenshotPath), { recursive: true });
  const screenshot = await client.Page.captureScreenshot({
    format: "png",
    captureBeyondViewport: true
  });
  fs.writeFileSync(screenshotPath, Buffer.from(screenshot.data, "base64"));
  if (
    !tabBar ||
    !tabBar.listPresent ||
    tabBar.display === "none" ||
    tabBar.visibility === "hidden" ||
    Number(tabBar.opacity) === 0 ||
    tabBar.width <= 0 ||
    tabBar.height <= 0 ||
    !tabBar.addButtonVisible
  )
    throw new Error(`Production tab bar is not visible: ${JSON.stringify(tabBar)}`);

  console.log(
    JSON.stringify(
      {
        status: "passed",
        platform: process.platform,
        browser: browserVersion.product,
        userAgent: browserVersion.userAgent,
        userDataIsolated: true,
        tabBar,
        screenshotPath
      },
      null,
      2
    )
  );
}

main()
  .catch((error) => {
    console.error(`Packaged tab bar smoke failed: ${error.stack || error}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await client?.close();
    } catch {
      // The app may have exited before CDP disconnected.
    }
    await stopApp();
    try {
      fs.rmSync(userData, { recursive: true, force: true });
    } catch {
      // Chromium can keep temporary files open for a short time after exit.
    }
  });
