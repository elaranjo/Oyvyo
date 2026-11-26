/* Native transport scope proof. Synthetic loopback-free public pages; no models,
 * chat/UI or task authorization fixtures are promoted to semantic acceptance. */
const { app, BrowserWindow } = require('electron');
const { WebContentsDebuggerAdapter } = require('../../dist/core/debugger_adapter');
const { HumanInteraction } = require('../../dist/ai/human_interaction');
const { CdpInputDispatcher } = require('../../dist/ai/cdp_input');
const assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path'), os = require('node:os'), crypto = require('node:crypto');
const sha = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const out = process.env.OYVYO_INPUT_SESSION_REPORT_DIR; assert.ok(out); fs.mkdirSync(out, { recursive: true }); assert.ok(!fs.existsSync(path.join(out, 'frozen-before-run.json')));
const modules = ['core/debugger_adapter', 'ai/input_session', 'ai/human_interaction', 'ai/cdp_input'];
const report = { schemaVersion: 1, createdAt: new Date().toISOString(), scriptSha256: sha(__filename), nativeElectronCdp: true, fullMainChatUi: false, actualModels: false, acceptance: 'not-attested',
 sourceSha256: Object.fromEntries(modules.map(n => ['src/' + n + '.ts', sha('src/' + n + '.ts')])), compiledSha256: Object.fromEntries(modules.map(n => ['dist/' + n + '.js', sha('dist/' + n + '.js')])), cases: [] };
fs.writeFileSync(path.join(out, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-input-session-')); app.setPath('userData', temp);
const page = 'data:text/html;charset=utf-8,' + encodeURIComponent('<!doctype html><button style="position:absolute;left:10px;top:10px;width:100px;height:40px">Public</button><input id="field" value="original"><script>window.events=[];for(const type of ["mousedown","mouseup","click","keydown","keyup","input"])document.addEventListener(type,()=>events.push(type));</script>');
let windows = [], adapter;
async function fresh() {
 if (adapter) await adapter.detach(); const old = windows; windows = [];
 for (let i = 0; i < 2; i++) { const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, backgroundThrottling: false } }); windows.push(win); await win.loadURL(page); }
 for (const win of old) win.destroy();
 adapter = new WebContentsDebuggerAdapter(); assert.ok(await adapter.attach(windows[0].webContents, 'original'));
}
async function state(win) { return win.webContents.executeJavaScript('({events:window.events,value:document.getElementById("field").value})'); }
(async () => { try {
 await app.whenReady();
 for (const strategy of ['human-click', 'cdp-click']) {
  await fresh(); const human = new HumanInteraction({ client: adapter });
  if (strategy === 'human-click') await human.click(30, 30); else await new CdpInputDispatcher().clickAt(adapter, 30, 30, { delayMs: 0 });
  const original = await state(windows[0]), decoy = await state(windows[1]); assert.equal(original.events.filter(x => x === 'click').length, 1); assert.deepEqual(decoy.events, []);
  report.cases.push({ strategy, change: 'none', exactlyOneClick: true, decoyUntouched: true });
 }
 for (const change of ['retarget', 'reattach', 'navigation']) for (const strategy of ['human-click', 'cdp-click', 'human-enter', 'human-type', 'cdp-clear']) {
  await fresh(); const original = windows[0].webContents, decoy = windows[1].webContents;
  await original.executeJavaScript('document.getElementById("field").focus()');
  const actual = original.debugger.sendCommand.bind(original.debugger); let changed = false; const commands = [];
  original.debugger.sendCommand = async (method, params) => {
   if (method.startsWith('Input.')) commands.push({ method, type: params.type || 'insertText' });
   const result = await actual(method, params);
   if (!changed && method.startsWith('Input.') && params.type !== 'mouseMoved') {
    changed = true;
    if (change === 'retarget') assert.ok(await adapter.attach(decoy, 'decoy'));
    else if (change === 'reattach') { await adapter.detach(); assert.ok(await adapter.attach(original, 'original')); }
    else await windows[0].loadURL(page + '%20');
   }
   return result;
  };
  const human = new HumanInteraction({ client: adapter }), cdp = new CdpInputDispatcher();
  const run = () => strategy === 'human-click' ? human.click(30, 30) : strategy === 'cdp-click' ? cdp.clickAt(adapter, 30, 30, { delayMs: 0 }) : strategy === 'human-enter' ? human.pressEnter() : strategy === 'human-type' ? human.typeText('public') : cdp.typeText(adapter, 'public', { clearFirst: true });
  await assert.rejects(run, /Input session changed after dispatch/); assert.ok(changed);
  const consequential = commands.filter(x => x.type !== 'mouseMoved'); assert.equal(consequential.length, 1);
  const untouched = await state(windows[1]); assert.deepEqual(untouched, { events: [], value: 'original' });
  if (change === 'navigation') assert.deepEqual(await state(windows[0]), { events: [], value: 'original' });
  report.cases.push({ strategy, change, commands, consequentialCommands: 1, noLaterDispatch: true, decoyUntouched: true, operationOutcome: 'possibly-applied-not-replayed' });
 }
 report.passed = true;
 } catch (error) { report.passed = false; report.failure = String(error.message); process.exitCode = 1; }
 finally { await adapter?.detach().catch(() => {}); for (const win of windows) if (!win.isDestroyed()) win.destroy(); fs.rmSync(temp, { recursive: true, force: true }); fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n'); console.log(JSON.stringify({ passed: report.passed, cases: report.cases.length, failure: report.failure, acceptance: 'not-attested' })); app.exit(process.exitCode || 0); }
})();
