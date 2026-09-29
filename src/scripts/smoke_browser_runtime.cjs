// Isolated Chromium fixture + real GGUF inference + real Rust + production CDP executor.
// Does not touch the user's tabs, settings or website accounts; never downloads models.
require('ts-node/register/transpile-only');
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { EmbeddedModels } = require('../ai/embedded_models');
const { VisualPerceptionLayer } = require('../ai/visual_perception');
const { HumanInteraction } = require('../ai/human_interaction');
const { ActionAgent } = require('../agents/action_agent');
const { evaluatePermission } = require('../agents/agent_permissions');
const { runBrowserTask } = require('../core/browser_task_runtime');
const { NativeCoreBridge } = require('../core/native_core_bridge');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-browser-smoke-'));
app.setPath('userData', temp);
let win; let embedded;
app.whenReady().then(async () => {
  win = new BrowserWindow({ show: false, width: 1000, height: 800, webPreferences: { nodeIntegration: false, contextIsolation: true, backgroundThrottling: false } });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(`<!doctype html><html><body>
    <h1>Reservas</h1><button role="tab" id="flights">Passagens</button><button role="tab">Hospedagens</button>
    <main id="content">Escolha Passagens para abrir o formulário de voos.</main>
    <script>window.clickCount=0;document.getElementById('flights').onclick=()=>{window.clickCount++;document.getElementById('content').innerHTML='<h2>Busca de voos</h2><label>Origem <input placeholder="Origem"></label><button>Buscar voos</button>';};</script>
    </body></html>`));
  win.webContents.debugger.attach('1.3');
  const domain = name => new Proxy({}, { get: (_, method) => args => win.webContents.debugger.sendCommand(`${name}.${String(method)}`, args) });
  const cdp = { Input: domain('Input'), Runtime: domain('Runtime'), Page: domain('Page'), DOM: domain('DOM'), Accessibility: domain('Accessibility') };
  const manager = {
    evaluate: async expression => (await cdp.Runtime.evaluate({ expression, returnByValue: true, awaitPromise: true })).result?.value,
    ensureConnection: async () => cdp, getClient: () => cdp,
    captureScreenshot: async () => (await cdp.Page.captureScreenshot({ format: 'png' })).data,
    waitForStability: async () => {},
  };
  const perception = new VisualPerceptionLayer(manager);
  const human = new HumanInteraction({ client: cdp });
  const agent = new ActionAgent({ aiControl: { getMode: () => 'AI' }, browserManager: manager, humanInteraction: human, visualPerception: perception });
  embedded = new EmbeddedModels({ modelsDir: process.env.OYVYO_TEST_MODELS_DIR || path.join(os.homedir(), 'Library/Application Support/oyvyo/models') });
  embedded.pinActiveTask();
  assert.equal(await embedded.ensureReady(), true, 'Real reasoning model must initialize');
  const events = [];
  const runtime = NativeCoreBridge.createNativeRuntime('smoke-real-cdp', 8, false);
  assert.ok(runtime);
  const result = await runBrowserTask({ instruction: 'Clique em Passagens para abrir o formulário de Busca de voos. Pare quando Busca de voos estiver visível.',
    reasoning: { chat: async request => { const response = await embedded.chat(request); console.log('LOCAL_RAW', response.response); return response; }, generate: embedded.generate.bind(embedded), listModels: embedded.listModels.bind(embedded) }, createRuntime: () => runtime, maxSteps: 8,
    deps: { actionAgent: agent, browserManager: manager, navigationTimeoutMs: 0,
      authorizeCommand: async (command, context) => ({ allowed: evaluatePermission(command, [], context).decision === 'allow' }),
      log: entry => { events.push(entry); console.log(JSON.stringify(entry)); },
    },
  });
  const clicks = await manager.evaluate('window.clickCount');
  const text = await manager.evaluate('document.body.innerText');
  console.log('SMOKE_RESULT', JSON.stringify({ success: result.success, reply: result.reply, clicks, text, state: runtime.getState(), history: runtime.getL1StepCount() }));
  assert.equal(result.success, true, result.reply);
  assert.equal(clicks, 1, 'Only one physical click may be dispatched');
  assert.ok(text.includes('Busca de voos'));
  assert.ok(runtime.getL1StepCount() >= 1);
}).catch(error => { console.error(error); process.exitCode = 1; }).finally(async () => {
  await embedded?.unload(true);
  win?.destroy();
  app.exit(process.exitCode || 0);
});
