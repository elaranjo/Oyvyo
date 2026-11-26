/* Actual isolated DOM + bounded AX extraction and production page adapter.
 * Scope/document ownership is a fixture for this standalone component probe.
 * Public synthetic values only; no chat/model/OS input/export destination. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
const http = require('node:http'), crypto = require('node:crypto'), assert = require('node:assert/strict'), Module = require('node:module');
const [output, mode, candidateFile, oldRuntime] = process.argv.slice(2);
assert(output && ['before', 'current'].includes(mode) && candidateFile && oldRuntime);
const out = path.resolve(output); fs.mkdirSync(out, { recursive: true }); assert(!fs.existsSync(path.join(out, 'results.json')));
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-hidden-structure-'));
app.setPath('userData', root); app.on('window-all-closed', () => {});
const sha = p => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const frozen = { ...JSON.parse(fs.readFileSync(candidateFile)).compiledSha256, [__filename]: sha(__filename),
  [path.resolve(candidateFile)]: sha(candidateFile), ...(mode === 'before' ? { [path.resolve(oldRuntime)]: sha(oldRuntime) } : {}) };
assert(Object.entries(frozen).every(([p, h]) => sha(p) === h));
const filename = path.resolve('dist/core/browser_task_runtime.js'), adapter = new Module(filename, module);
adapter.filename = filename; adapter.paths = module.paths;
// Test-only export; the private function's body is not replaced or rewritten.
adapter._compile(fs.readFileSync(mode === 'before' ? oldRuntime : filename, 'utf8') + '\nexports.probeReadAgentPage = readAgentPage;\n', filename);
const { PageUnderstandingService } = require('../../dist/ai/page_understanding_service');
const { AgentPrivateInputs } = require('../../dist/security/agent_private_input');
const report = { schemaVersion: 1, appPid: process.pid, mode, temporaryRoot: root, passed: false, frozenSha256: frozen,
  actualIsolatedDomAndBoundedAx: true, actualProductionPrivatePageAdapter: true, testOnlyFunctionExport: true,
  scopeAndDocumentOwnershipFixture: true, actualChatModelOrOsInput: false, acceptance: 'not-attested', cases: [] };
const save = () => fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n'); save();
let owner, server;
(async () => { try {
  await app.whenReady();
  server = http.createServer((req, res) => {
    res.setHeader('content-type', 'text/html');
    const kind = req.url.slice(1), value = 'SYNTHETIC_HIDDEN_AX_583741';
    const hidden = kind === 'metadata' ? `<meta name="csrf-token" content="${value}">` : kind === 'quoted-json' ? `<script>window.fixture={"api_key":"${value}"};</script>` : '';
    res.end(`<!doctype html><title>Public structure receipt</title>${hidden}<main><p>Cobalto threshold: 37.</p><button aria-label="${kind === 'public' ? 'Public button' : value}">Continue</button></main>`);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  for (const kind of ['public', 'metadata', 'quoted-json']) for (const withPrivateInputs of [false, true]) {
    owner = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    const url = `http://127.0.0.1:${server.address().port}/${kind}`; await owner.loadURL(url);
    const contents = owner.webContents; contents.debugger.attach('1.3');
    const send = (name, args) => contents.debugger.sendCommand(name, args);
    const { frameTree } = await send('Page.getFrameTree');
    const client = { Accessibility: Object.fromEntries(['enable', 'getRootAXNode', 'getChildAXNodes'].map(method => [method, args => send('Accessibility.' + method, args)])) };
    const scope = { profileId: 'public-probe', tabId: 'public-probe' };
    const manager = { getCurrentProfileId: () => scope.profileId, getCurrentTabId: () => scope.tabId, getAgentScopeRevision: () => 0,
      ensureConnection: async () => client, captureAgentDocument: async () => ({ frameId: frameTree.frame.id }),
      isAgentDocumentCurrent: async () => !contents.isDestroyed() && contents.getURL() === url,
      evaluateAgent: expression => contents.executeJavaScriptInIsolatedWorld(999, [{ code: expression }]) };
    const service = new PageUnderstandingService(manager, {}, true);
    const raw = await service.captureForAgent(scope), secret = 'SYNTHETIC_HIDDEN_AX_583741';
    assert(raw && raw.accessibilityTree?.length);
    assert.equal(JSON.stringify(raw.accessibilityTree).includes(secret), kind !== 'public');
    assert(!raw.fullText.includes(secret)); assert.equal(service.getCurrentSnapshot(), undefined);
    const inputs = withPrivateInputs ? new AgentPrivateInputs({ ...scope, url }) : undefined;
    const page = await adapter.exports.probeReadAgentPage(manager, 'Read Cobalto threshold', false, () => service.captureForAgent(scope), inputs, 'public-probe');
    const leaked = JSON.stringify(page).includes(secret);
    assert.equal(page.content.structure.status, 'available');
    assert.equal(leaked, mode === 'before' && kind !== 'public');
    assert.equal(page.content.structure.limitations.includes('protected_data_redacted'), mode === 'current' && kind !== 'public');
    assert(!Object.hasOwn(page, 'rawExportInspection'));
    report.cases.push({ kind, withPrivateInputs, passed: true, rawAxContainsSyntheticSecret: kind !== 'public',
      renderedTextContainsSecret: false, emittedStructureContainsSecret: leaked,
      structureRedactionDeclared: page.content.structure.limitations.includes('protected_data_redacted'), serviceCacheEmpty: service.getCurrentSnapshot() === undefined }); save();
    inputs?.clear(); contents.debugger.detach(); owner.destroy(); owner = undefined;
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
