/* Native Chromium/runtime/SDK/Rust proof. Planner and assessor are synthetic; no model-quality or task-delivery claim. */
const compiled = process.env.OYVYO_REFERENCE_COMPILED === '1';
if (!compiled) require('ts-node/register/transpile-only');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const { app, BrowserWindow } = require('electron');
const load = name => require(compiled ? path.resolve(__dirname, '../../dist', name) + '.js' : '../' + name);
const { BrowserManager } = load('core/browser_manager'), { PageUnderstandingService } = load('ai/page_understanding_service');
const { runBrowserTask } = load('core/browser_task_runtime'), { RustSidecarClient } = load('core/rust_sidecar_client');
const { VisualPerceptionLayer } = load('ai/visual_perception'), { HumanInteraction } = load('ai/human_interaction');
const { ActionAgent } = load('agents/action_agent'), { windowContextRegistry } = load('profiles/window_context_registry');
const out = process.env.OYVYO_REFERENCE_REPORT_DIR, binary = process.env.OYVYO_SIDECAR_PATH;
assert.ok(out && !fs.existsSync(out), 'Fresh report directory required'); assert.ok(binary && fs.existsSync(binary)); fs.mkdirSync(out, { recursive: true });
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const modules = ['core/browser_manager','core/browser_task_runtime','core/rust_sidecar_client','core/agent_page_structure','core/structure_read','core/goal_reconciliation','ai/page_understanding_service'];
const report = { scriptSha256: sha(__filename), sidecarSha256: sha(binary), sourceSha256: Object.fromEntries(modules.map(n => ['src/' + n + '.ts', sha('src/' + n + '.ts')])),
  compiledSha256: compiled ? Object.fromEntries(modules.map(n => ['dist/' + n + '.js', sha('dist/' + n + '.js')])) : {}, compiledRuntime: compiled,
  nativeElectronRuntimeSdkRust: true, realModelOrProvider: false, fullMainChatUi: false, acceptance: 'not-attested', cases: [] };
fs.writeFileSync(path.join(out, 'frozen-before-run.json'), JSON.stringify(report, null, 2));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-reference-read-')); app.setPath('userData', temp);
const line = 'Cobalto requested amount 37', secret = 'SYNTHETIC_REFERENCE_SECRET_c819';
const html = '<!doctype html><title>Public catalog</title><main><h1>Reference read index</h1><p>' + 'General catalog material. '.repeat(2000) + '</p><table><tr><th>Category</th><th>Amount</th></tr>' +
  Array.from({ length: 120 }, () => '<tr><td>Common public row</td><td>12</td></tr>').join('') + `<tr><td>${line}</td><td>Public</td></tr><tr><td>${secret}</td></tr></table>` +
  `<input name="apiToken" value="${secret}"></main>`;
let plannerCalls = 0, win, manager, sidecar, requestedReference, currentOffset;
const goalResponse = prompt => {
  const current = JSON.parse(prompt.match(/CURRENT PAGE \(reference page_after\): (.*)/)[1]);
  const table = current.content.structure.items.find(item => item.kind === 'table'); assert.ok(table?.reference);
  assert.ok(!table.text.includes(line)); assert.ok(!JSON.stringify(current).includes(secret)); requestedReference = table.reference;
  return { status: 'pending', completed: false, quote: '', confidence: 0.96, evidence: ['page_after'],
    explanation: 'Read the scoped table range before judging delivery', next_requirement: { kind: 'observation', missing_delivery: 'Requested table range', next_step: 'Read this precise current fragment',
      read: { reference: table.reference, start_utf16: currentOffset, max_utf16: line.length } } };
};
const server = http.createServer((req, res) => {
  if (req.method !== 'POST') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); return; }
  let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', () => { plannerCalls++;
    const input = JSON.parse(body), prompt = String(input.messages?.at(-1)?.content ?? '');
    console.log(JSON.stringify({ fixtureRequest: plannerCalls, required: input.format?.required, promptPrefix: prompt.slice(0, 80), feedback: prompt.match(/Previous planning attempt could not be used: ([^\n]*)/)?.[1] })); res.setHeader('content-type', 'application/json');
    const output = prompt.includes('TASK COMPLETION ASSESSMENT') ? goalResponse(prompt) :
      { action_type: 'wait', target_id: null, x: null, y: null, value: null, thought: 'The public catalog remains observable for reading', effect_dependency: 'independent' };
    res.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify(output) }, done: true })); });
});
(async () => { try {
  await app.whenReady(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false, partition: 'private-reference-fixture' } });
  const profile = { id: 'reference-profile', partition: 'private-reference-fixture', status: 'active', name: 'Synthetic', isDefault: false };
  windowContextRegistry.bindWindow(win, profile); assert.ok(windowContextRegistry.activateWindow(win, profile));
  manager = new BrowserManager({ maxConnectAttempts: 1 });
  const scope = { profileId: profile.id, tabId: 'reference-tab' };
  for (const variant of ['stable', 'scope-restored', 'document-mutated']) {
    report.stage = variant; const plannerBefore = plannerCalls;
    await win.loadURL(`http://127.0.0.1:${server.address().port}/${variant}`);
    assert.ok(await manager.attachToWebContents(win.webContents, scope.tabId));
    const offset = await manager.evaluateAgent(`document.querySelector('table').innerText.indexOf(${JSON.stringify(line)})`);
    assert.ok(offset > 600); currentOffset = offset; requestedReference = undefined;
    sidecar = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: path.join(temp, variant), OYVYO_MODELS_DIR: path.join(temp, 'uninstalled-models') } });
    await sidecar.start(); assert.ok(sidecar.status.capabilities.includes('agent.structure-read.v1'));
    let cancelled = false, screenshotCalls = 0, actionCalls = 0, assessments = 0, packet, accepted = false, mode = 'USER';
    const perception = new VisualPerceptionLayer(manager), aiControl = { getMode: () => mode, setMode: value => { mode = value; } };
    const human = new HumanInteraction({ getClient: () => manager.getClient(), evaluateAgent: expression => manager.evaluateAgent(expression) });
    const agent = new ActionAgent({ aiControl, humanInteraction: human, browserManager: manager, visualPerception: perception });
    const execute = agent.execute.bind(agent); agent.execute = async (...args) => { assert.equal(args[0].type, 'wait'); actionCalls++; return execute(...args); };
    const capture = manager.captureScreenshot.bind(manager); manager.captureScreenshot = async () => { screenshotCalls++; throw new Error('Unexpected screenshot'); };
    const next = sidecar.nextTaskAction.bind(sidecar); sidecar.nextTaskAction = async (...args) => { const result = await next(...args); console.log(JSON.stringify({ decision: result.kind, action: result.action?.actionType, failures: result.recovery?.failure_breakdown })); return result; };
    const observe = sidecar.observeTask.bind(sidecar); sidecar.observeTask = async (id, value) => {
      const ack = await observe(id, value);
      if (value.content?.structure?.read) { packet = value; accepted = Boolean(ack.observationFingerprint); cancelled = true; const error = new Error('Controlled stop after accepted scoped read'); error.name = 'AbortError'; throw error; }
      return ack;
    };
    const assess = sidecar.assessTaskCompletion.bind(sidecar); sidecar.assessTaskCompletion = async value => {
      const result = await assess(value); assessments++;
      if (variant === 'scope-restored') { const before = manager.getProfileContext(); manager.setProfileContext({ ...before, id: 'transient-reference-profile' }); manager.setProfileContext(before); }
      if (variant === 'document-mutated') await manager.evaluateAgent("document.querySelector('table').append(document.createTextNode('Changed by controlled fixture'))");
      return result;
    };
    const reasoning = { id: 'synthetic-assessor', provider: 'embedded', listModels: async () => [], generate: async () => { throw new Error('No text planning outside Rust'); }, chat: async request => {
      const prompt = request.messages.map(message => String(message.content)).join('\n');
      if (!prompt.includes('TASK COMPLETION ASSESSMENT')) return { response: JSON.stringify({ effect: 'confirmed', impact: 'nonblocking', evidence: ['before_page','after_page'], uncertainty: null }) };
      return { response: JSON.stringify(goalResponse(prompt)) };
    } };
    try {
      const result = await runBrowserTask({ instruction: 'Read the public catalog details', browserScope: scope, sidecar, reasoning,
        planner: { provider: 'ollama', endpoint: `http://127.0.0.1:${server.address().port}` }, plannerModel: 'synthetic-planner',
        deps: { aiControl, actionAgent: agent, browserManager: manager, pageUnderstanding: new PageUnderstandingService(manager), log: () => {}, isCancelled: () => cancelled } });
      assert.equal(result.success, false); assert.ok(accepted && packet, `Read not reached: ${result.reply}; plannerCalls=${plannerCalls - plannerBefore}; assessments=${assessments}`); assert.equal(assessments, 1); assert.equal(plannerCalls - plannerBefore, 2);
      assert.equal(packet.content.structure.read.source_reference, requestedReference);
      assert.ok(!JSON.stringify(packet).includes(secret)); assert.equal(actionCalls, 1); assert.equal(screenshotCalls, 0);
      if (variant === 'stable') { assert.equal(packet.content.structure.read.status, 'available'); assert.equal(packet.content.structure.blocks[0].text, line); }
      else { assert.equal(packet.content.structure.read.status, 'unavailable'); assert.equal(packet.content.structure.read.reason, 'context_changed'); assert.deepEqual(packet.content.structure.blocks, []); }
      report.cases.push({ scenario: variant, acceptedRequestAndReceipt: true, sameTaskOnlyWaitAndNoScreenshot: true, protectedEchoAbsent: true, cancelledBeforeDelivery: true });
    } finally { manager.captureScreenshot = capture; await sidecar.stop(1500); sidecar = undefined; }
  }
  report.passed = true;
} catch (error) { report.passed = false; report.failure = { name: error.name, message: error.message }; process.exitCode = 1;
} finally {
  await sidecar?.stop(1500).catch(() => {}); await manager?.disconnect().catch(() => {}); if (win && !win.isDestroyed()) win.destroy();
  await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true });
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ passed: report.passed, stage: report.stage, cases: report.cases.length, failure: report.failure })); app.exit(process.exitCode || 0);
} })();
