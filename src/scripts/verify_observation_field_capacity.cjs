/* Production isolated observation source over actual Chromium fields.
 * Synthetic public data only; no chat/model/action or user profile. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http');
const crypto = require('node:crypto'), assert = require('node:assert/strict');
const [output, mode, candidateFile, oldTask] = process.argv.slice(2);
assert(output && ['before', 'current'].includes(mode) && candidateFile && oldTask);
const out = path.resolve(output); fs.mkdirSync(out, { recursive: true }); assert(!fs.existsSync(path.join(out, 'results.json')));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-field-capacity-'));
app.setPath('userData', root); app.on('window-all-closed', () => {});
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const frozen = { ...JSON.parse(fs.readFileSync(candidateFile)).compiledSha256, [__filename]: sha(__filename),
  [path.resolve(candidateFile)]: sha(candidateFile), ...(mode === 'before' ? { [path.resolve(oldTask)]: sha(oldTask) } : {}) };
assert(Object.entries(frozen).every(([p, h]) => sha(p) === h));
const task = mode === 'before' ? JSON.parse(fs.readFileSync(oldTask)).script : require('../../dist/core/browser_task_runtime').TASK_OBSERVATION;
const report = { schemaVersion: 1, appPid: process.pid, mode, temporaryRoot: root, frozenSha256: frozen, passed: false,
  actualIsolatedChromiumFieldsAndShadowRoot: true, actualChatModelOrAction: false, acceptance: 'not-attested', cases: [] };
const save = () => fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n'); save();
let owner, server;
(async () => { try {
  await app.whenReady(); server = http.createServer((_req, res) => { res.setHeader('content-type', 'text/html'); res.end('<!doctype html><title>Public capacity fixture</title><p>Public receipt</p>'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const cases = ['count-boundary', 'count-overflow', 'field-boundary', 'field-overflow', 'total-boundary', 'total-overflow', 'metadata-overflow', 'shadow-overflow'];
  for (const kind of cases) {
    owner = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    await owner.loadURL(`http://127.0.0.1:${server.address().port}/`);
    const setup = `(() => { const kind=${JSON.stringify(kind)};const add=(parent,n,units,placeholder='')=>{const fragment=document.createDocumentFragment();for(let i=0;i<n;i++){const field=document.createElement('textarea');field.style.display='none';field.value='a'.repeat(units);field.placeholder=placeholder;fragment.append(field);}parent.append(fragment);};
      if(kind.startsWith('count-'))add(document.body,kind==='count-boundary'?4096:4097,0);
      if(kind==='field-boundary'||kind==='field-overflow')add(document.body,1,kind==='field-boundary'?65528:65529);
      if(kind==='total-boundary'||kind==='total-overflow'){add(document.body,2,65528);if(kind==='total-overflow')add(document.body,1,1);}
      if(kind==='metadata-overflow')add(document.body,1,0,'a'.repeat(32765));
      if(kind==='shadow-overflow'){add(document.body,1,65528);const host=document.createElement('div');document.body.append(host);const root=host.attachShadow({mode:'open'});add(root,1,65528);add(root,1,1);}
      return true;})()`;
    await owner.webContents.executeJavaScriptInIsolatedWorld(999, [{ code: setup }]);
    const over = kind.endsWith('overflow');
    // Electron intentionally hides renderer exception messages at its bridge.
    // Observe the exact thrown capacity error inside the isolated context,
    // without rewriting the production reader expression itself.
    const checked = await owner.webContents.executeJavaScriptInIsolatedWorld(999, [{ code: `(() => {try {return {ok:true,value:${task}};}catch(error){return {ok:false,capacity:error.name==='Error'&&error.message==='Agent field inspection capacity unavailable'};}})()` }]);
    const rejected = checked.ok === false, raw = checked.value;
    if (rejected) assert.equal(checked.capacity, true);
    assert.equal(rejected, mode === 'current' && over);
    const units = raw?.fields.reduce((sum, field) => sum + Object.values(field).reduce((n, v) => n + (typeof v === 'string' ? v.length : 0), 0), 0);
    if (!rejected) {
      assert(raw.text.includes('Public receipt'));
      if (kind === 'count-boundary') assert.equal(raw.fields.length, 4096);
      if (kind === 'field-boundary') assert.equal(units, 65536);
      if (kind === 'total-boundary') assert.equal(units, 131072);
      if (mode === 'before' && over) assert(kind === 'count-overflow' ? raw.fields.length > 4096 : kind === 'field-overflow' || kind === 'metadata-overflow' ? units > 65536 : units > 131072);
    }
    report.cases.push({ kind, passed: true, oversized: over, rejected, returnedFieldCount: raw?.fields.length ?? null,
      returnedStringUtf16Units: units ?? null, noPartialObservationReturned: rejected ? raw === undefined : true }); save();
    owner.destroy(); owner = undefined;
  }
  report.passed = true;
} catch (error) { report.error = String(error.stack || error); process.exitCode = 1; }
finally {
  if (owner && !owner.isDestroyed()) owner.destroy(); server?.closeAllConnections();
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  report.frozenInputsUnchanged = Object.entries(frozen).every(([p, h]) => sha(p) === h);
  if (!report.frozenInputsUnchanged) { report.passed = false; process.exitCode = 1; }
  save(); console.log(JSON.stringify({ passed: report.passed, cases: report.cases.length, error: report.error })); app.exit(process.exitCode || 0);
} })();
