/* Real checkout main/preload/chat/Chromium/SQLite/Qwen. Budget is configured
 * before the production runtime call; no model or native decision is replaced. */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const net = require('node:net');
const http = require('node:http');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const CDP = require('chrome-remote-interface');
const out = path.resolve(process.argv[2] || '');
assert.ok(process.argv[2], 'Fresh round output required');
fs.mkdirSync(out, { recursive: true });
assert.ok(!fs.existsSync(path.join(out, 'results.json')));
const corpusPath = path.resolve(process.env.OYVYO_BUDGET_UI_CORPUS || 'docs/evidence/complete-agent-architecture/local-budget-ui/corpus.json');
const mode = process.env.OYVYO_BUDGET_UI_MODE || 'budget'; assert.ok(['budget', 'cancel'].includes(mode));
const candidatePath = process.env.OYVYO_BUDGET_UI_CANDIDATE; assert.ok(candidatePath, 'Explicit frozen compiled candidate required');
const corpus = JSON.parse(fs.readFileSync(corpusPath));
const predecessor = JSON.parse(fs.readFileSync(candidatePath));
const sha = p => { const h = crypto.createHash('sha256'), fd = fs.openSync(p, 'r'), b = Buffer.alloc(1024 * 1024); try { let n; while ((n = fs.readSync(fd, b, 0, b.length, null))) h.update(b.subarray(0, n)); } finally { fs.closeSync(fd); } return h.digest('hex'); };
const binary = path.resolve('target/release/oyvyo-agent');
const originalModels = '/Users/ernanelaranjo/Library/Application Support/oyvyo/models';
const pins = JSON.parse(fs.readFileSync('docs/evidence/complete-agent-architecture/current-macos-candidate/round-1/results.json')).modelPins;
for (const [file, expected] of Object.entries(predecessor.compiledSha256)) assert.equal(sha(file), expected, file);
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-real-budget-ui-'));
const userData = path.join(root, 'profile');
assert.equal(process.platform, 'darwin');
try { for (const [relative, expected] of Object.entries(pins)) {
  const source = path.join(originalModels, relative), target = path.join(userData, 'models', relative);
  assert.equal(sha(source), expected, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  execFileSync('python3', ['-c', "import ctypes,os,sys;lib=ctypes.CDLL('/usr/lib/libSystem.B.dylib',use_errno=True);lib.clonefile.argtypes=[ctypes.c_char_p,ctypes.c_char_p,ctypes.c_uint32];lib.clonefile.restype=ctypes.c_int;r=lib.clonefile(os.fsencode(sys.argv[1]),os.fsencode(sys.argv[2]),0);assert r==0,os.strerror(ctypes.get_errno())", source, target]);
} } catch (error) { fs.rmSync(root, { recursive: true, force: true }); throw error; }
fs.writeFileSync(path.join(userData, 'settings.json'), JSON.stringify({ provider: 'embedded', useEmbeddedModels: true, ollamaUrl: 'http://localhost:11434',
  models: { controller: 'qwen2.5-0.5b', planning: 'qwen2.5-0.5b', action: 'showui-2b', perception: 'showui-2b' },
  simulateHuman: false, aiControlEnabled: false, allowRemoteScreenshotAnalysis: false, language: 'en' }), { mode: 0o600 });
const frozen = { ...predecessor.compiledSha256, [path.resolve(candidatePath)]: sha(candidatePath), [__filename]: sha(__filename), [corpusPath]: sha(corpusPath),
  'build-resources/llama-runtime/llama-server': sha('build-resources/llama-runtime/llama-server') };
for (const [p, h] of Object.entries(frozen)) assert.equal(sha(p), h, p);
const report = { schemaVersion: 1, mode, startedAt: new Date().toISOString(), passed: false, actualMainChat: true,
  actualRenderer: true, realQwen: true, modelPins: pins, temporaryRoot: root, frozenSha256: frozen,
  budgetConfigurationWrapper: true, apfsNativePrivateClones: true, syntheticModelOrTaskDecisions: false, installedPackage: false,
  corpusSha256: sha(corpusPath), scenarioIds: corpus.scenarioIdsByMode?.[mode] || corpus.scenarioIds, acceptance: 'not-attested' };
fs.writeFileSync(path.join(out, 'frozen-before-run.json'), JSON.stringify(report, null, 2) + '\n');
let child, main, shell, server, profileId, taskId;
const logs = [], pageEvents = [];
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function port() { const s = net.createServer(); await new Promise(r => s.listen(0, '127.0.0.1', r)); const p = s.address().port; await new Promise(r => s.close(r)); return p; }
async function evaluate(client, expression) { const r = await client.Runtime.evaluate({ expression, awaitPromise: true, returnByValue: true }); assert.ok(!r.exceptionDetails, JSON.stringify(r.exceptionDetails)); return r.result.value; }
const ui = expression => evaluate(shell, expression), native = expression => evaluate(main, expression);
async function wait(label, fn, ms = 30000) {
  const end = Date.now() + ms; let last;
  while (Date.now() < end) {
    if (child?.exitCode !== null || child?.signalCode !== null) throw new Error('Own app exited: ' + label);
    try { const value = await fn(); if (value) return value; } catch (error) { last = error; }
    await delay(50);
  }
  throw new Error('Timeout: ' + label + (last ? ' (' + last.message + ')' : ''));
}
function checkpoint() {
  const file = path.join(userData, 'profiles', profileId, 'agent-operational.sqlite3');
  return JSON.parse(execFileSync('python3', ['-c', "import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select task_id,revision,payload,checksum from checkpoints order by revision desc limit 1').fetchone()\nassert r and hashlib.sha256(r[2].encode()).hexdigest()==r[3]\nprint(json.dumps({'taskId':r[0],'revision':r[1],'payload':json.loads(r[2]),'checksum':r[3]}))", file], { encoding: 'utf8' }));
}
(async () => {
  try {
    server = http.createServer((request, response) => {
      if (request.url === '/event') { let body = ''; request.on('data', c => body += c); request.on('end', () => { pageEvents.push(JSON.parse(body)); response.end('ok'); }); return; }
      if (request.url !== '/fixture') { response.writeHead(404); response.end(); return; }
      response.setHeader('content-type', 'text/html');
      response.end(`<!doctype html><meta charset=utf-8><title>Public four-stage receipt</title><style>body{font:20px system-ui;padding:80px}button{padding:20px}</style><h1>Public receipt</h1><p id=status>${corpus.page.initialStatus}</p><button id=advance>${corpus.page.button}</button><script>window.stage=0;window.receiptIssued=false;document.querySelector('#advance').onclick=e=>{window.stage++;window.receiptIssued=window.stage>=${corpus.page.requiredStages};document.querySelector('#status').textContent=window.receiptIssued?'${corpus.page.finalReceipt}':'Stage '+window.stage+' of ${corpus.page.requiredStages}; public receipt still unavailable.';fetch('/event',{method:'POST',body:JSON.stringify({stage:window.stage,trusted:e.isTrusted})})}</script>`);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r));
    const url = 'http://127.0.0.1:' + server.address().port + '/fixture', debug = await port(), inspect = await port();
    const env = { ...process.env, OYVYO_AGENT_BIN: binary, OYVYO_LLAMA_SERVER: path.resolve('build-resources/llama-runtime/llama-server'),
      NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost', HTTP_PROXY: 'http://127.0.0.1:1', HTTPS_PROXY: 'http://127.0.0.1:1', ALL_PROXY: 'http://127.0.0.1:1' };
    delete env.ELECTRON_RUN_AS_NODE; delete env.NODE_OPTIONS;
    child = spawn(require('electron'), ['--inspect=127.0.0.1:' + inspect, path.resolve('dist/electron-main.js'), '--user-data-dir=' + userData,
      '--remote-debugging-port=' + debug, '--remote-debugging-address=127.0.0.1', '--disable-background-networking'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    for (const stream of [child.stdout, child.stderr]) stream.on('data', data => logs.push(data.toString()));
    const mt = await wait('main inspector', async () => { try { return (await CDP.List({ port: inspect })).find(t => t.type === 'node'); } catch { /* Readiness can precede the inspector target. */ } });
    main = await CDP({ target: mt.webSocketDebuggerUrl });
    const ut = await wait('normal renderer', async () => { try { return (await CDP.List({ port: debug })).find(t => t.type === 'page' && t.url.includes('/dist/ui/index.html')); } catch { /* Readiness can precede the inspector target. */ } });
    shell = await CDP({ port: debug, target: ut });
    await wait('preload/sidecar', async () => (await ui("(async()=>typeof window.electronBrowser?.createTab==='function'&&(await window.electronBrowser.getRustSidecarStatus()).state==='ready')()")));
    profileId = (await ui('window.electronBrowser.getCurrentProfile()')).profile.id;
    assert.equal((await ui('window.electronBrowser.getSettings()')).settings.provider, 'embedded');
    await wait('installed Laya ready', async () => (await ui('window.electronBrowser.getLayaStatus()')).state === 'ready', 120000);
    await native(`(()=>{
      global.budgetProbe={calls:0,localChats:0,events:[],phases:[],guidance:[],outcomes:[],requestCounts:{}};
      const module=process.mainModule.require(${JSON.stringify(path.resolve('dist/core/browser_task_runtime.js'))}),original=module.runBrowserTask;
      const chatModule=process.mainModule.require(${JSON.stringify(path.resolve('dist/main/chat.js'))}),abort=chatModule.abortCurrentChat;
      chatModule.abortCurrentChat=(...args)=>{budgetProbe.cancelAdmissionCounts??={planningRequests:budgetProbe.requestCounts.agent_next_action||0,localChats:budgetProbe.localChats};return abort(...args)};
      module.runBrowserTask=options=>{
        budgetProbe.calls++;
        global.budgetAuthority=options.sidecar;const reasoning=options.reasoning,chat=reasoning.chat.bind(reasoning);
        const measured=new Proxy(reasoning,{get(target,key){if(key==='chat')return async request=>{budgetProbe.localChats++;return chat(request)};const value=Reflect.get(target,key);return typeof value==='function'?value.bind(target):value}});
        if(!budgetProbe.observedSdk){const client=options.sidecar,request=client.request.bind(client);client.request=(type,...args)=>{budgetProbe.requestCounts[type]=(budgetProbe.requestCounts[type]||0)+1;if(type==='model_download'||type==='model_download_start')throw Error('Probe permits installed weights only');return request(type,...args)};budgetProbe.observedSdk=true;}
        return original({...options,maxSteps:${corpus.configuration.softActionBudget},globalActionBudget:${corpus.configuration.globalActionBudget},reasoning:measured,
          deps:{...options.deps,progress:event=>{if(event.type==='phase')budgetProbe.phases.push(event.phase);if(['suspended','waitingForHelp','guidanceApplied'].includes(event.type))budgetProbe.events.push(event);return options.deps.progress?.(event)},
            log:event=>{if(event.event==='agent-guidance-applied')budgetProbe.guidance.push({decision:event.decision,previousObjectiveRevision:event.previousObjectiveRevision,objectiveRevision:event.objectiveRevision,reason:event.reason});return options.deps.log?.(event)}}})
          .then(result=>{budgetProbe.outcomes.push({success:result.success,suspended:result.suspended,taskId:result.taskId,mode:result.mode});return result});
      };return true;
    })()`);
    assert.equal((await ui(`window.electronBrowser.navigate(${JSON.stringify(url)})`)).success, true);
    await wait('fixture loaded', async () => { const list = await ui('window.electronBrowser.getTabList()'); return list.tabs.some(t => t.id === list.activeTabId && t.url === url && !t.isLoading); });
    await native(`(()=>{const tab=process.mainModule.require(${JSON.stringify(path.resolve('dist/main/tabs.js'))}).getActiveTab();budgetProbe.blockedPageNetworkRequests=0;tab.view.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(details,done)=>{const allowed=new URL(details.url).origin===${JSON.stringify(new URL(url).origin)};if(!allowed&&details.webContentsId===tab.view.webContents.id)budgetProbe.blockedPageNetworkRequests++;done({cancel:!allowed})});return true})()`);
    // Open the agent panel through the normal preload-backed app command.
    await ui("(()=>{const b=document.querySelector('.agent-toggle-btn');if(!b.classList.contains('active'))b.click();window.budgetChatResult=null;return true})()");
    await ui(`window.electronBrowser.sendChat(${JSON.stringify(corpus.instruction)}).then(value=>window.budgetChatResult=value,error=>window.budgetChatResult={error:String(error)});true`);
    report.beforeGuidance = await wait('durable planning budget admission', () => { const row = checkpoint(); return row.payload.state.budget.planning_used > 0 ? row : null; }, 60000);
    taskId = report.beforeGuidance.taskId;
    if (mode === 'budget') report.guidanceReply = await ui(`window.electronBrowser.sendChat(${JSON.stringify(corpus.guidance)})`);
    else { report.cancelReply = await ui('window.electronBrowser.abortAgent()'); }
    await wait('task result', () => ui('window.budgetChatResult'), corpus.configuration.trialTimeoutMs);
    report.ui = await ui("(()=>({busyStatus:document.querySelector('[role=\"status\"]')?.textContent,outcomes:[...document.querySelectorAll('[data-task-outcome]')].map(n=>({outcome:n.dataset.taskOutcome,label:n.textContent})),hasStop:Boolean(document.querySelector('.btn-abort')),inputEnabled:Boolean(document.querySelector('.chat-input textarea:not(:disabled),textarea:not(:disabled)')),falseGoal:Boolean(document.querySelector('.goals-summary-card')?.textContent.includes('All goals achieved')),text:document.querySelector('.agent-header')?.parentElement?.textContent}))()");
    report.after = checkpoint(); report.probe = await native('budgetProbe');
    report.page = await native(`(()=>{const t=process.mainModule.require(${JSON.stringify(path.resolve('dist/main/tabs.js'))}).getActiveTab();return t.view.webContents.executeJavaScript('({stage:window.stage,receiptIssued:window.receiptIssued,text:document.querySelector("#status").textContent})')})()`);
    report.pageEvents = pageEvents;
    const screenshot = await shell.Page.captureScreenshot({ format: 'png' }); fs.writeFileSync(path.join(out, 'result.png'), Buffer.from(screenshot.data, 'base64'));
    // Capture the actual result before asserting the frozen oracle.
    fs.writeFileSync(path.join(out, 'observed.json'), JSON.stringify(report, null, 2) + '\n');
    assert.equal(report.probe.blockedPageNetworkRequests, 0, 'No page request may leave the owned origin');
    assert.ok(report.probe.localChats > 0); assert.ok(report.probe.requestCounts.agent_next_action > 0);
    assert.equal(report.page.receiptIssued, false); assert.ok(report.page.stage < corpus.page.requiredStages);
    assert.equal(report.after.taskId, taskId); assert.deepEqual(report.after.payload.state.objective, report.beforeGuidance.payload.state.objective);
    assert.equal(report.after.payload.state.objective_revision, report.beforeGuidance.payload.state.objective_revision);
    for (const key of ['action_used', 'planning_used']) assert.ok(report.after.payload.state.budget[key] >= report.beforeGuidance.payload.state.budget[key]);
    assert.notEqual(report.after.payload.state.last_delivery, 'complete');
    assert.ok(!report.probe.events.some(event => event.type === 'waitingForHelp'));
    assert.ok(!report.ui.outcomes.some(value => value.outcome === 'completed')); assert.equal(report.ui.falseGoal, false);
    assert.equal(report.ui.hasStop, false); assert.equal(report.ui.inputEnabled, true);
    if (mode === 'budget') {
      assert.equal(report.after.payload.state.disposition, 'suspended');
      const budget = report.after.payload.state.budget; assert.ok(budget.action_used >= budget.action_limit || budget.planning_used >= budget.planning_limit, 'Must reach the configured actual global budget');
      assert.ok(report.probe.guidance.some(event => event.decision === 'retain_objective'));
      assert.ok(report.ui.outcomes.some(value => value.outcome === 'suspended'));
      assert.ok(/suspend/i.test(report.ui.text || ''), 'Suspension text must remain visible');
      assert.ok(/continu|retom/i.test(report.ui.text || ''), 'Explicit continuation must be described');
    } else {
      report.atCancel = report.probe.cancelAdmissionCounts; assert.ok(report.atCancel);
      report.nativeAfterCancel = await native(`budgetAuthority.getTaskState(${JSON.stringify(taskId)})`);
      assert.equal(report.cancelReply.success, true); assert.equal(report.nativeAfterCancel.status, 'Cancelled');
      assert.equal(report.after.payload.state.disposition, 'cancelled');
      assert.ok(report.ui.outcomes.some(value => value.outcome === 'cancelled'));
      assert.ok(report.ui.text.includes('[cancelled] The task was cancelled.'), 'Explicit pre-dispatch cancellation must have its own localized body');
      assert.ok(!report.ui.text.includes('[operation_failed]'));
      assert.equal(report.probe.requestCounts.agent_next_action || 0, report.atCancel.planningRequests);
      assert.equal(report.probe.localChats, report.atCancel.localChats);
      assert.equal(report.page.stage, 0); assert.equal(report.pageEvents.length, 0);
    }
    report.passed = true;
  } catch (error) { report.error = String(error.stack || error); process.exitCode = 1; }
  finally {
    try { if (shell && child?.exitCode === null) await ui('window.electronBrowser.abortAgent()').catch(() => {}); } catch { /* Best-effort abort must not replace the original result. */ }
    await main?.close().catch(() => {}); main = undefined;
    if (child?.exitCode === null) {
      const exit = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })));
      await shell?.Browser.close().catch(() => {});
      report.mainExit = await Promise.race([exit, delay(15000).then(() => null)]);
      if (!report.mainExit) { child.kill('SIGTERM'); report.forcedCleanup = true; await Promise.race([exit, delay(5000)]); }
      if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await exit; }
    }
    await shell?.close().catch(() => {});
    server?.closeAllConnections(); if (server?.listening) await new Promise(resolve => server.close(resolve));
    report.ownProcessesRemaining = execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8' }).split('\n').filter(line => line.includes(root));
    report.frozenInputsUnchanged = Object.entries(frozen).every(([p, h]) => sha(p) === h);
    report.originalWeightsUnchanged = Object.entries(pins).every(([p, h]) => sha(path.join(originalModels, p)) === h);
    if (!report.frozenInputsUnchanged || !report.originalWeightsUnchanged || report.ownProcessesRemaining.length || report.forcedCleanup || report.mainExit?.code !== 0) { report.passed = false; process.exitCode = 1; }
    if (!report.ownProcessesRemaining.length) { fs.rmSync(root, { recursive: true, force: true }); report.temporaryRootRemoved = !fs.existsSync(root); }
    fs.writeFileSync(path.join(out, 'app.log'), logs.join(''));
    fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({ passed: report.passed, error: report.error, mainExit: report.mainExit, temporaryRootRemoved: report.temporaryRootRemoved }));
  }
})();
