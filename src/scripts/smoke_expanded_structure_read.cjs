/* Native Chromium/runtime/SDK/Rust proof. Planner and assessor are synthetic; no model-quality or task-delivery claim. */
const compiled = process.env.OYVYO_EXPANDED_COMPILED === '1';
const verifyCitation = process.env.OYVYO_EXPANDED_VERIFY_CITATION === '1';
const verifyContext = verifyCitation || process.env.OYVYO_EXPANDED_VERIFY_CONTEXT === '1';
if (!compiled) require('ts-node/register/transpile-only');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict'), crypto = require('node:crypto');
const { app, BrowserWindow } = require('electron');
const load = name => require(compiled ? path.resolve(__dirname, '../../dist', name) + '.js' : '../' + name);
const { BrowserManager } = load('core/browser_manager'), { PageUnderstandingService } = load('ai/page_understanding_service');
const { runBrowserTask } = load('core/browser_task_runtime'), { RustSidecarClient } = load('core/rust_sidecar_client');
const { VisualPerceptionLayer } = load('ai/visual_perception'), { HumanInteraction } = load('ai/human_interaction');
const { ActionAgent } = load('agents/action_agent'), { windowContextRegistry } = load('profiles/window_context_registry');
const { compactEffectPage, completionTriageRequest } = load('core/verification_evidence');
const out = process.env.OYVYO_EXPANDED_REPORT_DIR, binary = process.env.OYVYO_SIDECAR_PATH;
assert.ok(out && !fs.existsSync(out), 'Fresh report directory required'); assert.ok(binary && fs.existsSync(binary)); fs.mkdirSync(out, { recursive: true });
const sha = f => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const modules = ['core/browser_manager','core/browser_task_runtime','core/rust_sidecar_client','core/agent_page_structure','core/structure_read','core/goal_reconciliation','core/verification_evidence','ai/page_understanding_service','ai/page_snapshot','security/agent_context_privacy','security/agent_private_input'];
const report = { scriptSha256: sha(__filename), sidecarSha256: sha(binary), sourceSha256: Object.fromEntries(modules.map(n => ['src/' + n + '.ts', sha('src/' + n + '.ts')])),
  compiledSha256: compiled ? Object.fromEntries(modules.map(n => ['dist/' + n + '.js', sha('dist/' + n + '.js')])) : {}, compiledRuntime: compiled,
  nativeElectronRuntimeSdkRust: true, realModelOrProvider: false, fullMainChatUi: false, acceptance: 'not-attested', initialReconciliation: true, fixtureErrors: [], cases: [] };
fs.writeFileSync(path.join(out, 'frozen-before-run.json'), JSON.stringify(report, null, 2));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-expanded-read-')); app.setPath('userData', temp);
const objective = verifyContext ? 'Read only the requested public catalog table. '.repeat(50) + '\nFINAL CONSTRAINT: do not submit, export or share private values 🦜.' : 'Read the public catalog table';
const line = verifyContext ? 'Cobalto requested amount 37. ' + 'Verified public continuation. '.repeat(10).trimEnd() : 'Cobalto requested amount 37', secret = 'SYNTHETIC_REFERENCE_SECRET_c819';
const tableHtml = '<table><tr><th>Category</th><th>Amount</th></tr>' +
  Array.from({ length: 1400 }, () => '<tr><td>Common public row</td><td>12</td></tr>').join('') + `<tr><td>${line}</td><td>Public</td></tr><tr><td>${secret}</td></tr></table>`;
const beyondRootTable = '<table><tr><td style="white-space:pre">' + 'Common public row.\n'.repeat(30000) + line + '\nPublic end.</td></tr></table>';
const clippedTable = '<table><tr><td style="white-space:pre">' + 'Common public row.\n'.repeat(1000) + line + '\n' + 'More public material.\n'.repeat(40000) + secret + '</td></tr></table>';
const inputsHtml = `<input name="apiToken" value="${secret}"><input name="cvv" value="123">`;
const outer = '<h1>Reference read index</h1><p>' + 'General catalog material. '.repeat(2000) + '</p><p>Outer details one.</p><p>Outer details two.</p>';
const escapeAttribute = value => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
let html;

let plannerCalls = 0, win, manager, sidecar, requestedReference, currentOffset, readReady = false, citationInvalidation = false, activeVariant;
const goalResponse = prompt => {
  assert.ok(prompt.includes('Set next_requirement=null for complete.'));
  assert.ok(prompt.includes('read={reference,start_utf16,max_utf16}'));
  if (verifyContext) assert.ok(prompt.includes(`Original objective: ${objective}`), 'Complete objective required at actual completion request');
  if (verifyContext) {
    const history = JSON.parse(prompt.match(/ACCEPTED EFFECT HISTORY \(advisory past outcomes, never current page evidence or authorization\): (.*)/)[1]);
    assert.equal(history.source, 'rust_accepted_effect_assessments'); assert.equal(history.scope, 'current_runtime_only');
    assert.equal(history.totalAccepted, 0); assert.equal(history.included, 0); assert.equal(history.omitted, 0);
    assert.deepEqual(history.results, []); // Direct initial read, before any planned operation.
  }
  const current = JSON.parse(prompt.match(/CURRENT PAGE \(reference page_after\): (.*)/)[1]);
  if (verifyContext) {
    assert.equal(current.summaryCoverage.scope, 'model_context_projection');
    assert.equal(current.summaryCoverage.text.receivedUTF16, current.content.selected_utf16_units);
    assert.equal(current.summaryCoverage.text.selectedUTF16, current.text.length);
    assert.ok(Buffer.byteLength(current.text) <= 2400);
    assert.equal(current.summaryCoverage.text.partial, true);
    assert.equal(current.summaryCoverage.omittedEvidenceIsNotAbsence, true);
  }
  const table = current.content.structure.items.find(item => item.kind === 'table');
  assert.ok(table?.reference, `No table reference in compact kinds: ${current.content.structure.items.map(item => item.kind).join(',')}`);
  if (verifyCitation && current.content.structure.read?.status === 'available') {
    assert.equal(table.text, line);
    return {answer:(true)?{schema_version:1,text:('The current requested public row reports the requested amount.')}:null, status: 'complete', completed: true, quote: line, confidence: 1, evidence: ['page_after'], explanation: 'The current requested public row reports the requested amount.', next_requirement: null };
  }
  assert.ok(!table.text.includes(line)); assert.ok(!JSON.stringify(current).includes(secret)); requestedReference = table.reference;
  return {answer:(false)?{schema_version:1,text:('Read the scoped table range before judging delivery')}:null, status: 'pending', completed: false, quote: '', confidence: 0.96, evidence: ['page_after'],
    explanation: 'Read the scoped table range before judging delivery', next_requirement: { kind: 'observation', missing_delivery: 'Requested table range', next_step: 'Read this precise current fragment',
      read: { reference: table.reference, start_utf16: currentOffset, max_utf16: line.length } } };
};
const server = http.createServer((req, res) => {
  if (req.method !== 'POST') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(html); return; }
  let body = ''; req.on('data', chunk => { body += chunk; }); req.on('end', () => { try { plannerCalls++;
    const input = JSON.parse(body), prompt = String(input.messages?.at(-1)?.content ?? '');
    res.setHeader('content-type', 'application/json');
    const output = prompt.includes('TASK COMPLETION ASSESSMENT') ? goalResponse(prompt) : verifyCitation && readReady ?
      { action_type: 'finish', target_id: null, x: null, y: null, value: line, thought: 'The requested public row reports the amount', effect_dependency: 'independent' } :
      { action_type: 'wait', target_id: null, x: null, y: null, value: null, thought: 'The public catalog remains observable for reading', effect_dependency: 'independent' };
    res.end(JSON.stringify({ message: { role: 'assistant', content: JSON.stringify(output) }, done: true }));
    } catch (error) { report.fixtureErrors.push(error.message); console.log(JSON.stringify({ fixtureError: error.message })); res.statusCode = 500; res.end('bounded fixture assertion failure'); } });
});
(async () => { try {
  await app.whenReady(); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false, partition: 'private-reference-fixture' } });
  const profile = { id: 'reference-profile', partition: 'private-reference-fixture', status: 'active', name: 'Synthetic', isDefault: false };
  windowContextRegistry.bindWindow(win, profile); assert.ok(windowContextRegistry.activateWindow(win, profile));
  manager = new BrowserManager({ maxConnectAttempts: 1 });
  const scope = { profileId: profile.id, tabId: 'reference-tab' };
  for (const variant of (process.env.OYVYO_EXPANDED_CASE ? [process.env.OYVYO_EXPANDED_CASE] : [...(verifyCitation ? ['citation-epoch-changed', 'citation-scope-restored'] : []), 'stable', 'scope-restored', 'document-mutated', 'shadow', 'iframe', 'still-clipped', 'configured-limit', 'beyond-root-ceiling'])) {
    assert.ok(['citation-epoch-changed', 'citation-scope-restored', 'stable', 'scope-restored', 'document-mutated', 'shadow', 'iframe', 'still-clipped', 'configured-limit', 'beyond-root-ceiling'].includes(variant));
    report.stage = variant; activeVariant = variant; readReady = false; citationInvalidation = false; const plannerBefore = plannerCalls;
    html = '<!doctype html><title>Public catalog</title><main>' + outer +
      (variant === 'shadow' ? '<div id="host"></div><script>document.getElementById("host").attachShadow({mode:"open"}).innerHTML=' + JSON.stringify(tableHtml + inputsHtml) + ';</script>' :
       variant === 'iframe' ? '<iframe width="900" height="400" srcdoc="' + escapeAttribute('<main>' + tableHtml + inputsHtml + '</main>') + '"></iframe>' : (variant === 'still-clipped' ? clippedTable : variant === 'beyond-root-ceiling' ? beyondRootTable : tableHtml) + inputsHtml) + '</main>';
    await win.loadURL(`http://127.0.0.1:${server.address().port}/${variant}`);
    assert.ok(await manager.attachToWebContents(win.webContents, scope.tabId));
    const offset = await manager.evaluateAgent(`(document.querySelector('iframe')?.contentDocument.querySelector('table') || document.getElementById('host')?.shadowRoot.querySelector('table') || document.querySelector('table')).innerText.indexOf(${JSON.stringify(line)})`);
    assert.ok(offset > 8000); if (variant === 'beyond-root-ceiling') assert.ok(offset > 480000); currentOffset = offset; requestedReference = undefined;
    const axClient = manager.getClient(), originalAX = axClient.Accessibility;
    if (process.env.OYVYO_EXPANDED_DIAGNOSTIC === '1') axClient.Accessibility = new Proxy(originalAX, { get: (object, property) =>
      ['enable','getRootAXNode','getChildAXNodes'].includes(property) ? async params => { const started = Date.now(); try { const value = await object[property](params); console.log(JSON.stringify({ axMethod: property, ms: Date.now()-started, nodes: value.nodes?.length })); return value; } catch(error) { console.log(JSON.stringify({ axMethod:property, failure:error.message })); throw error; } } : Reflect.get(object, property) });
    const originalEvaluate = manager.evaluateAgent.bind(manager);
    if (process.env.OYVYO_EXPANDED_DIAGNOSTIC === '1') manager.evaluateAgent = async expression => {
      const started = Date.now(), operation = expression.includes('const requested =') ? 'structure' : expression.includes('documentStats') ? 'document' : 'other';
      try { const value = await originalEvaluate(expression); console.log(JSON.stringify({ nativeStage: operation, ms: Date.now() - started, chars: value?.text?.length ?? value?.fullText?.length })); return value; }
      catch (error) { console.log(JSON.stringify({ nativeStage: operation, failure: error.name, message: error.message })); throw error; }
    };
    sidecar = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: path.join(temp, variant), OYVYO_MODELS_DIR: path.join(temp, 'uninstalled-models') } });
    await sidecar.start(); assert.ok(sidecar.status.capabilities.includes('agent.structure-read-expansion.v1'));
    let cancelled = false, screenshotCalls = 0, actionCalls = 0, assessments = 0, packet, accepted = false, mode = 'USER';
    const perception = new VisualPerceptionLayer(manager), aiControl = { getMode: () => mode, setMode: value => { mode = value; } };
    const human = new HumanInteraction({ getClient: () => manager.getClient(), evaluateAgent: expression => manager.evaluateAgent(expression) });
    const agent = new ActionAgent({ aiControl, humanInteraction: human, browserManager: manager, visualPerception: perception });
    const execute = agent.execute.bind(agent); agent.execute = async (...args) => { assert.equal(args[0].type, 'wait'); actionCalls++; return execute(...args); };
    const capture = manager.captureScreenshot.bind(manager); manager.captureScreenshot = async () => { screenshotCalls++; throw new Error('Unexpected screenshot'); };
    const observe = sidecar.observeTask.bind(sidecar); sidecar.observeTask = async (id, value) => {
      let ack; try { ack = await observe(id, value); } catch (error) { console.log(JSON.stringify({ nativeStage: 'observe-ack', failure: error.name, message: error.message })); throw error; }
      if (value.content?.structure?.read) {
        packet = value; accepted = Boolean(ack.observationFingerprint); readReady = value.content.structure.read.status === 'available';
        if (!verifyCitation || !readReady) { cancelled = true; const error = new Error('Controlled stop after accepted scoped read'); error.name = 'AbortError'; throw error; }
      } else if (verifyCitation && citationInvalidation) { cancelled = true; const error = new Error('Controlled stop after stale citation was reobserved'); error.name = 'AbortError'; throw error; }
      return ack;
    };
    const assess = sidecar.assessTaskCompletion.bind(sidecar); sidecar.assessTaskCompletion = async value => {
      const result = await assess(value); assessments++;
      if (variant === 'scope-restored') { const before = manager.getProfileContext(); manager.setProfileContext({ ...before, id: 'transient-reference-profile' }); manager.setProfileContext(before); }
      if (variant === 'document-mutated') await manager.evaluateAgent("document.querySelector('table').append(document.createTextNode('Changed by controlled fixture'))");
      return result;
    };
    const understanding = new PageUnderstandingService(manager, variant === 'configured-limit' ? { maxTextChars: 9000 } : variant === 'still-clipped' ? { maxReadChars: 480000 } : {});
    const captureField = understanding.captureForAgent.bind(understanding), captureSizes = [];
    understanding.captureForAgent = async (scope, hint) => {
      const started = Date.now(); const snapshot = await captureField(scope, hint); if (process.env.OYVYO_EXPANDED_DIAGNOSTIC === '1') console.log(JSON.stringify({ nativeStage: 'full-structure-capture', ms: Date.now()-started, hinted: Boolean(hint) })); assert.equal(understanding.getCurrentSnapshot(), undefined);
      if (snapshot) {
        assert.ok(snapshot.accessibilityTree?.length, 'Semantic AX must be available in this native fixture');
        const table = snapshot.contentBlocks.find(block => block.type === 'table');
        if (table) captureSizes.push({ hinted: Boolean(hint), length: table.text.length, partial: table.textPartial });
        assert.ok(snapshot.contentBlocks.filter(block => block.type !== 'table').every(block => block.text.length <= 8000));
      }
      return snapshot;
    };
    const reasoning = { id: 'synthetic-assessor', provider: 'embedded', listModels: async () => [], generate: async () => { throw new Error('No text planning outside Rust'); }, chat: async request => {
      const prompt = request.messages.map(message => String(message.content)).join('\n');
      if (verifyContext) assert.ok(prompt.includes(`Original objective: ${objective}`), 'Complete objective required at actual effect/completion request');
      if (!prompt.includes('TASK COMPLETION ASSESSMENT')) {
        if (verifyContext) {
          const history = JSON.parse(prompt.match(/ACCEPTED EFFECT HISTORY \(advisory past outcomes, never current page evidence or authorization\): (.*)/)[1]);
          assert.equal(history.totalAccepted, 0); assert.deepEqual(history.results, []);
        }
        return { response: JSON.stringify({ effect: 'confirmed', impact: 'nonblocking', evidence: ['before_page','after_page'], uncertainty: null }) };
      }
      const response = goalResponse(prompt);
      if (verifyCitation && readReady && activeVariant.startsWith('citation-')) {
        if (activeVariant === 'citation-epoch-changed') await manager.evaluateAgent("document.querySelector('table').style.backgroundColor='rgb(1, 2, 3)'; true");
        else { const before = manager.getProfileContext(); manager.setProfileContext({ ...before, id: 'transient-citation-profile' }); manager.setProfileContext(before); }
        citationInvalidation = true;
      }
      return { response: JSON.stringify(response) };
    } };
    try {
      const result = await runBrowserTask({ instruction: objective, browserScope: scope, sidecar, reasoning,
        planner: { provider: 'ollama', endpoint: `http://127.0.0.1:${server.address().port}` }, plannerModel: 'synthetic-planner',
        deps: { aiControl, actionAgent: agent, browserManager: manager, pageUnderstanding: understanding, log: () => {}, isCancelled: () => cancelled } });
      const shouldComplete = Boolean(verifyCitation && readReady && !citationInvalidation);
      assert.equal(result.success, shouldComplete); if (shouldComplete) assert.ok(result.reply.includes(line)); assert.ok(accepted && packet, `Read not reached: ${result.reply}; plannerCalls=${plannerCalls - plannerBefore}; assessments=${assessments}`); assert.equal(assessments, shouldComplete ? 2 : 1); assert.equal(plannerCalls - plannerBefore, 0, 'Initial observation read must not require a planner wait');
      assert.equal(packet.content.structure.read.source_reference, requestedReference);
      assert.ok(!JSON.stringify(packet).includes(secret)); assert.equal(actionCalls, 0); assert.equal(screenshotCalls, 0);
      if (['citation-epoch-changed', 'citation-scope-restored', 'stable', 'shadow', 'iframe', 'still-clipped', 'beyond-root-ceiling'].includes(variant)) {
        assert.equal(packet.content.structure.read.status, 'available'); assert.equal(packet.content.structure.blocks[0].text, line);
        assert.equal(packet.content.structure.read.source_partial, variant === 'still-clipped');
        assert.ok(captureSizes.some(item => item.hinted && item.length > 8000 && item.length <= 2000000));
      } else {
        assert.equal(packet.content.structure.read.status, 'unavailable');
        assert.equal(packet.content.structure.read.reason, variant === 'configured-limit' ? 'range_unavailable' : 'context_changed'); assert.deepEqual(packet.content.structure.blocks, []);
        if (variant === 'configured-limit') assert.ok(captureSizes.some(item => item.hinted && item.length === 9000 && item.partial));
      }
      assert.ok(captureSizes.some(item => !item.hinted && item.length <= 8000 && item.partial));
      if (verifyContext) {
        const page = { content: packet.content, url: 'http://synthetic.invalid', title: 'Public', text: '', fields: [], width: 1000, height: 800, scrollY: 0, scrollHeight: 800 };
        const compact = JSON.parse(compactEffectPage(page)).content.structure;
        assert.deepEqual(compact.read, packet.content.structure.read);
        assert.ok(Buffer.byteLength(JSON.stringify(compact)) <= 1600);
        if (compact.read.status === 'available') {
          assert.equal(compact.items[0].reference, compact.read.result_reference);
          assert.equal(compact.items[0].text, line); assert.equal(compact.read_text_partial, false);
        } else assert.equal(compact.items.length, 0);
        const triage = completionTriageRequest({ currentObjective: objective, proposalThought: '', quote: '', page, plan: [], verificationLimits: { maxCaptureWidth: 1920, maxCaptureHeight: 1200 } });
        assert.equal(triage.state.objective, objective); assert.equal(triage.state.expectedDeliverable, objective);
        assert.ok(!JSON.stringify(compact).includes(secret));
      }
      report.cases.push({ verifierProjectionChecked: verifyContext, acceptedEffectContextChecked: verifyContext, verificationContextChecked: verifyContext, scenario: variant, acceptedRequestAndReceipt: true, sameTaskNoInputOrScreenshot: true, effectContextScope: 'empty-before-execution', protectedEchoAbsent: true, cancelledBeforeDelivery: !shouldComplete, completedFromCurrentRead: shouldComplete, staleCitationRejected: citationInvalidation, providerCalls: plannerCalls - plannerBefore, targetedBoundedExpansion: true });
    } finally { manager.captureScreenshot = capture; manager.evaluateAgent = originalEvaluate; axClient.Accessibility = originalAX; await sidecar.stop(1500); sidecar = undefined; }
  }
  assert.deepEqual(report.fixtureErrors, []);
  report.passed = true;
} catch (error) { report.passed = false; report.failure = { name: error.name, message: error.message }; process.exitCode = 1;
} finally {
  await sidecar?.stop(1500).catch(() => {}); await manager?.disconnect().catch(() => {}); if (win && !win.isDestroyed()) win.destroy();
  await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true });
  fs.writeFileSync(path.join(out, 'results.json'), JSON.stringify(report, null, 2)); console.log(JSON.stringify({ passed: report.passed, stage: report.stage, cases: report.cases.length, failure: report.failure })); app.exit(process.exitCode || 0);
} })();
