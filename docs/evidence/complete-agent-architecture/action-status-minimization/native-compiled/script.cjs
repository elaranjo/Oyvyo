/* eslint-disable @typescript-eslint/no-var-requires */
// Synthetic local page + native Electron IPC/CDP. No providers, models or user profile.
const compiled = process.env.OYVYO_STATUS_COMPILED === '1';
if (!compiled) require('ts-node/register/transpile-only');
const load = modulePath => require(compiled ? require('node:path').resolve(__dirname, '../../dist', modulePath)+'.js' : '../'+modulePath);
const { app, BrowserWindow } = require('electron');
const { BrowserManager } = load('core/browser_manager');
const { HumanInteraction } = load('ai/human_interaction');
const { VisualPerceptionLayer } = load('ai/visual_perception');
const { ActionAgent } = load('agents/action_agent');
const { safeAgentFailure } = load('security/agent_failure');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const out = process.env.OYVYO_STATUS_REPORT_DIR;
assert.ok(out, 'A fresh report directory is required');
fs.mkdirSync(out, { recursive: true });
assert.ok(!fs.existsSync(path.join(out, 'frozen-before-run.json')), 'Use a fresh report directory');
const sourcePaths = ['src/agents/action_agent.ts', 'src/agents/action_queue.ts', 'src/ai/human_interaction.ts',
  'src/core/browser_manager.ts', 'src/ai/visual_perception.ts', 'src/ai/embedded_models.ts', 'src/security/agent_failure.ts'];
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), acceptance: 'not-attested',
  scriptSha256: sha(__filename), sourceSha256: Object.fromEntries(sourcePaths.map(p => [p, sha(p)])),
  nativeElectronIpcCdp: true, typeScriptSourceViaTsNode: !compiled, compiledRuntime: compiled,
  compiledSha256: compiled ? Object.fromEntries(['agents/action_agent','agents/action_queue','ai/embedded_models','ai/visual_perception','ai/human_interaction','core/browser_manager','security/agent_failure'].map(p => ['dist/'+p+'.js',sha('dist/'+p+'.js')])) : {}, realModelOrProvider: false, fullMainChatUi: false, cases: [] };
fs.writeFileSync(path.join(out, 'frozen-before-run.json'), JSON.stringify(report, null, 2)+'\n');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-status-minimization-'));
app.setPath('userData', temp);
const preload = path.join(temp, 'status-preload.cjs');
fs.writeFileSync(preload, `const {contextBridge,ipcRenderer}=require('electron');const states=[];ipcRenderer.on('agent-status',(_event,state)=>states.push(state));contextBridge.exposeInMainWorld('statusFixture',{read:()=>states});`);
const canary = 'SYNTHETIC-PRIVATE-status-native-72f1';
const page = '<!doctype html><input id="edit" aria-label="Public text"><select id="choice"><option value="">Choose</option><option value="'+canary+'">Public option</option></select><button id="button">Public button</button>';
const diagnostics = [];
const methods = ['log', 'warn', 'error'];
const originals = Object.fromEntries(methods.map(method => [method, console[method]]));
for (const method of methods) console[method] = (...args) => { diagnostics.push([method, ...args]); };
let win, manager;
(async () => {
  try {
    await app.whenReady();
    win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false, preload } });
    await win.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(page));
    manager = new BrowserManager({ maxConnectAttempts: 1 });
    assert.ok(await manager.attachToWebContents(win.webContents, 'status-fixture'));
    const perception = new VisualPerceptionLayer(manager);
    const human = new HumanInteraction({ getClient: () => manager.getClient(), evaluateAgent: expression => manager.evaluateAgent(expression) });
    let publications = 0;
    const agent = new ActionAgent({ aiControl: { getMode: () => 'AI' }, humanInteraction: human, browserManager: manager,
      visualPerception: perception, statusPublisher: payload => { ++publications; win.webContents.send('agent-status', payload); } });
    async function marked(tag) {
      const marks = await perception.markInteractiveElements({ renderMarkers: false });
      const mark = marks.find(item => item.tagName.toLowerCase() === tag);
      assert.ok(mark, 'Expected synthetic control must be observable');
      return mark;
    }
    const edit = await marked('input');
    await agent.execute({ type: 'replaceText', data: { id: edit.id, text: canary }, targetObservation: edit.observationId });
    assert.equal(await manager.evaluateAgent(`document.getElementById('edit').value === ${JSON.stringify(canary)}`), true);
    report.cases.push({ scenario: 'replace-text', originalValueReachedNativeControl: true });
    const select = await marked('select');
    await agent.execute({ type: 'selectOption', data: { id: select.id, value: canary }, targetObservation: select.observationId });
    assert.equal(await manager.evaluateAgent(`document.getElementById('choice').value === ${JSON.stringify(canary)}`), true);
    report.cases.push({ scenario: 'select-option', originalValueReachedNativeControl: true });
    await agent.execute({ type: 'inspectScreen', data: { query: canary } });
    await agent.execute({ type: 'macroAction', data: { name: canary, actions: [{ type: 'checkCDP' }] } });
    await agent.interpret(canary);
    await assert.rejects(agent.execute({ type: canary, data: { text: canary } }), /Unsupported action command/);
    report.cases.push({ scenario: 'refused-command', rejectedBeforeInput: true });
    let received = [];
    for (let attempt = 0; attempt < 50; ++attempt) {
      received = await win.webContents.executeJavaScript('window.statusFixture.read()');
      if (received.length === publications) break;
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    assert.equal(received.length, publications, 'Every publication must reach the native renderer');
    assert.ok(received.length > 10);
    assert.ok(!JSON.stringify(received).includes(canary), 'Renderer status must not contain private payload');
    assert.ok(!JSON.stringify(diagnostics).includes(canary), 'Diagnostic console must not contain private payload');
    const completed = received.at(-1).queue.completed;
    assert.equal(completed.length, 5);
    assert.deepEqual(completed.map(task => task.command), ['replaceText', 'selectOption', 'inspectScreen', 'macroAction', 'unknown'].map(type => ({ type })));
    assert.equal(completed.at(-1).error, 'operation_failed');
    assert.ok(received.some(state => state.lastAction === 'selectOption'));
    assert.ok(received.some(state => state.lastAction === 'inspectScreen'));
    assert.ok(received.some(state => state.lastAction === 'macroAction'));
    report.cases.push({ scenario: 'ipc-status', allPublicationsReceived: true, statusCount: received.length,
      commandPayloadAbsent: true, lastActionClosed: true, refusedTypeClosed: true, diagnosticPayloadAbsent: true });
    report.passed = true;
  } catch (error) {
    report.passed = false; report.failure = safeAgentFailure(error); process.exitCode = 1;
    // Closed metadata only; retain failure stage via the cases already completed.
  } finally {
    await manager?.disconnect().catch(() => {});
    if (win && !win.isDestroyed()) win.destroy();
    fs.rmSync(temp, { recursive: true, force: true });
    for (const method of methods) console[method] = originals[method];
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2)+'\n');
    console.log(JSON.stringify({ passed: report.passed, cases: report.cases.length, acceptance: 'not-attested' }));
    app.exit(process.exitCode || 0);
  }
})();
