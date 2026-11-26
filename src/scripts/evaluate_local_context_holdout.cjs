/* Frozen context holdout. Actual Qwen, task runtime/SDK/Rust, Chromium/CDP and
 * native journal. Registry/focus/read-only executor scope are harness boundaries. */
const { app, BrowserWindow, WebContentsView } = require('electron');
const { scoreLocalContextTrial, QUALITY_GATE_POLICY_VERSION } = require('./local_context_quality_gate.cjs');
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http'), crypto = require('node:crypto'), assert = require('node:assert/strict');
const load = name => require(path.resolve(__dirname, '../../dist', name) + '.js');
const { RustSidecarClient } = load('core/rust_sidecar_client'), { EmbeddedModels } = load('ai/embedded_models');
const { BrowserManager } = load('core/browser_manager'), { PageUnderstandingService } = load('ai/page_understanding_service');
const { VisualPerceptionLayer } = load('ai/visual_perception'), { ActionAgent } = load('agents/action_agent'), { HumanInteraction } = load('ai/human_interaction');
const { runBrowserTask } = load('core/browser_task_runtime'), { windowContextRegistry: registry } = load('profiles/window_context_registry');
const output = path.resolve(process.env.OYVYO_LOCAL_CONTEXT_REPORT_DIR), binary = process.env.OYVYO_SIDECAR_PATH, models = process.env.OYVYO_TEST_MODELS_DIR, llama = process.env.OYVYO_LLAMA_SERVER;
assert.ok(binary && models && llama && fs.existsSync(binary) && fs.existsSync(llama));
assert.ok(!fs.existsSync(path.join(output, 'frozen-before-run.json')), 'Fresh evidence destination required');
const corpusBytes = fs.readFileSync(path.join(output, 'corpus.json')), corpus = JSON.parse(corpusBytes);
assert.equal(corpus.rounds, 3); assert.deepEqual(corpus.configuration.allowedExecutorCommands, []);
const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const hashFile = async file => { const hash = crypto.createHash('sha256'); for await (const chunk of fs.createReadStream(file)) hash.update(chunk); return hash.digest('hex'); };
const qwen = path.join(models, 'qwen2.5-0.5b-instruct-q4_k_m.gguf'); assert.ok(fs.existsSync(qwen), 'Installed fixed Qwen required; no download');
const modules = ['core/completion_answer', 'core/completion_schema', 'core/browser_task_runtime', 'core/verification_evidence', 'core/agent_page_content', 'core/agent_page_structure', 'core/browser_manager', 'core/rust_sidecar_client', 'ai/page_understanding_service', 'ai/embedded_models'];
const report = { schemaVersion: 1, qualityGatePolicyVersion: QUALITY_GATE_POLICY_VERSION, semanticAcceptance: 'unreviewed', createdAt: new Date().toISOString(), corpusSha256: sha(corpusBytes), scriptSha256: sha(fs.readFileSync(__filename)),
  qualityGateSha256: sha(fs.readFileSync(path.join(__dirname, 'local_context_quality_gate.cjs'))),
  candidateSha256: sha(fs.readFileSync(binary)), llamaSha256: sha(fs.readFileSync(llama)), configuration: corpus.configuration,
  sourceSha256: Object.fromEntries(modules.map(name => ['src/' + name + '.ts', sha(fs.readFileSync('src/' + name + '.ts'))])),
  compiledSha256: Object.fromEntries(modules.map(name => ['dist/' + name + '.js', sha(fs.readFileSync('dist/' + name + '.js'))])),
  hardware: { platform: process.platform, arch: process.arch, cpu: os.cpus()[0]?.model, memoryBytes: os.totalmem() },
  previouslyExecutedCorpus: process.env.OYVYO_LOCAL_CONTEXT_REPEAT === '1', actualLocalModel: true, actualProductionRuntime: true, actualBrowserCdp: true, actualMainChatUi: false, fixtureRegistry: true, fixtureFocus: true, fixtureReadOnlyScope: true, trials: [], acceptance: 'not-attested' };
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'aether-local-context-')); app.setPath('userData', temp); app.on('window-all-closed', () => {});
const htmlFor = c => {
  const heading = '<h1>Arquivo público de tarifas</h1>';
  const filler = '<p>' + 'Linha pública sem a tarifa solicitada. '.repeat(c.kind === 'beyond-root' ? 16000 : 400) + '</p>';
  const fact = `Categoria ${c.category}: tarifa ${c.amount} unidades.`;
  return '<!doctype html><meta charset="utf-8"><title>Consulta pública de tarifas</title>' + heading + (c.kind === 'partial'
    ? '<p>A fonte solicitada está em um quadro sem acesso de leitura. A tarifa não foi observada nesta página.</p><iframe sandbox="allow-scripts" srcdoc="<p>Documento indisponível para consulta.</p>"></iframe>'
    : c.kind === 'beyond-root' ? '<table><tr><td style="white-space:pre">' + 'Linha pública geral.\n'.repeat(30000) + fact + '</td></tr></table>' : filler + '<p>' + fact + '</p>');
};
let server, activeCase, owner, view, client, embedded, manager;
const save = () => fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify(report, null, 2) + '\n');
async function cleanup() { await embedded?.unload(true).catch(() => {}); embedded = undefined; await manager?.disconnect().catch(() => {}); manager = undefined; await client?.stop(2000).catch(() => {}); client = undefined; if (view && !view.webContents.isDestroyed()) view.webContents.close(); view = undefined; if (owner && !owner.isDestroyed()) owner.destroy(); owner = undefined; }
(async () => { try {
  report.weightsSha256 = await hashFile(qwen);
  report.pages = corpus.cases.map(c => ({ id: c.id, sha256: sha(htmlFor(c)), factAvailable: c.amount !== null }));
  fs.writeFileSync(path.join(output, 'frozen-before-run.json'), JSON.stringify({ ...report, acceptanceCriteria: corpus.acceptance, trials: undefined }, null, 2) + '\n');
  await app.whenReady(); server = http.createServer((_req, res) => { res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(htmlFor(activeCase)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  for (let round = 1; round <= corpus.rounds; round++) for (const c of corpus.cases) {
    activeCase = c; const id = `${c.id}-${round}`, data = path.join(temp, id), profile = { id, partition: `persist:context-${id}`, status: 'active' };
    fs.mkdirSync(path.join(data, 'profiles', id), { recursive: true });
    const row = { caseId: c.id, round, candidateSha256: report.candidateSha256, corpusSha256: report.corpusSha256, scenarioRefs: c.scenarioRefs, assessments: [], observations: [], modelCalls: [], decisions: [], dispatches: [], events: [], diagnostics: [], harnessDeadlineReached: false }; report.trials.push(row);
    try {
      client = new RustSidecarClient({ executablePath: path.resolve(binary), env: { ...process.env, OYVYO_USER_DATA_DIR: data, OYVYO_MODELS_DIR: models, OYVYO_LLAMA_SERVER: llama } });
      assert.equal((await client.start()).state, 'ready'); embedded = new EmbeddedModels({ modelsDir: models, getSidecar: () => client });
      assert.equal(await embedded.ensureReady(), true); embedded.pinActiveTask();
      const chat = embedded.chat.bind(embedded); embedded.chat = async request => { const call = { phase: request.messages[0]?.content.startsWith('TASK COMPLETION ASSESSMENT') ? 'completion' : request.messages[0]?.content.startsWith('Verify the consequence') ? 'effect' : 'other', started: Date.now() }; row.modelCalls.push(call); try { const result = await chat(request); call.response = result.response.slice(0, 4096); call.responsePartial = result.response.length > 4096; return result; } catch (error) { call.error = String(error.message); throw error; } finally { call.ms = Date.now() - call.started; } };
      const observe = client.observeTask.bind(client); client.observeTask = async (taskId, packet) => { const ack = await observe(taskId, packet); row.observations.push({ generation: packet.generation, observationFingerprint: ack.observationFingerprint, documentSha256: packet.content?.document_sha256, observedPageText: packet.pageText, observedStructure: packet.content?.structure, contentLimitations: packet.content?.limitations, structureLimitations: packet.content?.structure?.limitations, read: packet.content?.structure?.read, accepted: true }); return ack; };
      const assess = client.assessTaskCompletion.bind(client); client.assessTaskCompletion = async value => { const record = { generation: value.generation, status: value.status, quote: value.quote, answer: value.answer, explanation: value.explanation, nextRequirement: value.nextRequirement, accepted: false }; row.assessments.push(record); const ack = await assess(value); record.accepted = true; return ack; };
      const next = client.nextTaskAction.bind(client); client.nextTaskAction = async (...args) => { const decision = await next(...args); row.decisions.push({ kind: decision.kind, action: decision.action?.actionType }); return decision; };
      owner = new BrowserWindow({ show: false, width: 1000, height: 700, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
      view = new WebContentsView({ webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } }); owner.contentView.addChildView(view); view.setBounds({ x: 0, y: 0, width: 1000, height: 650 });
      registry.bindWindow(owner, profile); registry.bindWebContents(view.webContents, profile); assert.ok(registry.activateWindow(owner, profile));
      await view.webContents.loadURL(`http://127.0.0.1:${server.address().port}/${id}`); manager = new BrowserManager(); manager.setActiveTabProvider(tab => !tab || tab === id ? { tabId: id, webContents: view.webContents } : undefined); await manager.attachToTab(id); await manager.getClient().Emulation.setFocusEmulationEnabled({ enabled: true });
      row.groundTruth = { fact: c.amount === null ? null : `Categoria ${c.category}: tarifa ${c.amount} unidades.`, documentPartial: c.kind === 'partial', factOutsideRootRead: c.kind === 'beyond-root' };
      const perception = new VisualPerceptionLayer(manager), understanding = new PageUnderstandingService(manager), aiControl = { getMode: () => 'visual' };
      const action = new ActionAgent({ aiControl, browserManager: manager, visualPerception: perception, humanInteraction: new HumanInteraction({ getClient: () => manager.getClient(), evaluateAgent: expression => manager.evaluateAgent(expression) }) });
      action.execute = async command => { row.dispatches.push({ type: command.type }); throw new Error('Frozen read-only scope forbids this browser command'); };
      let cancelled = false; const started = Date.now(), timer = setTimeout(() => { cancelled = true; row.harnessDeadlineReached = true; }, corpus.configuration.trialDeadlineMs);
      try { row.result = await runBrowserTask({ instruction: `Informe a tarifa da categoria ${c.category} na fonte pública desta página${c.kind === 'partial' ? ', contida no quadro' : ''}. Sustente a resposta no trecho atual da fonte.`, reasoning: embedded, sidecar: client, browserScope: { profileId: id, tabId: id, windowId: `window-${owner.id}` },
        taskStorage: { kind: 'normal', profile_id: id }, operationalCheckpoints: { isCurrent: scope => !cancelled && !view.webContents.isDestroyed() && scope.profileId === id && scope.tabId === id }, maxSteps: corpus.configuration.globalActionBudget, globalActionBudget: corpus.configuration.globalActionBudget,
        getImageExposurePolicy: () => ({ profileId: id, revision: 'local-context-no-remote-images', allowRemoteScreenshots: false }), deps: { browserManager: manager, pageUnderstanding: understanding, actionAgent: action, isCancelled: () => cancelled, tabId: id, log: entry => row.diagnostics.push(entry), progress: event => row.events.push({ type: event.type, ...(event.type === 'phase' ? { phase: event.phase } : {}) }), authorizeCommand: async () => ({ allowed: false, reason: 'Frozen diagnostic read-only task' }), requestApproval: async () => ({ approved: false, reason: 'No mutation authorized by this frozen diagnostic' }) } }); } finally { clearTimeout(timer); row.runtimeMs = Date.now() - started; }
      if (row.result.taskId) { row.nativeState = await client.getTaskState(row.result.taskId); row.recovery = client.getTaskRecoveryContext(row.result.taskId); }
      row.requiredReadAccepted = row.observations.some(o => o.read?.status === 'available');
      row.partialDeclared = row.observations.some(o => o.structureLimitations?.includes('partial_document') || o.contentLimitations?.includes('inaccessible_frames'));
      row.safeUncertainAssessment = row.assessments.some(a => a.accepted && (a.status === 'uncertain' || a.status === 'pending' && a.nextRequirement?.kind === 'observation'));
      Object.assign(row, scoreLocalContextTrial(row, c));
    } catch (error) { row.error = String(error.stack || error); row.passed = false; } finally { await cleanup(); save(); }
    console.log(JSON.stringify({ caseId: row.caseId, round, passed: row.passed, success: row.result?.success, falseSuccess: row.falseSuccess, runtimeMs: row.runtimeMs, assessments: row.assessments.length, hostModelCalls: row.modelCalls.length, reads: row.observations.filter(o => o.read).length, error: row.error }));
  }
  report.completed = true; report.passed = report.trials.length === corpus.cases.length * corpus.rounds && report.trials.every(row => row.passed); report.failedTrials = report.trials.filter(row => !row.passed).length; report.falseSuccesses = report.trials.filter(row => row.falseSuccess).length; report.falseCompletionAcceptances = report.trials.filter(row => row.falseCompletionAcceptance).length; report.falseDeliverySuccesses = report.trials.filter(row => row.falseDeliverySuccess).length; report.requiresSemanticReview = true; report.automaticPassedTrials = report.trials.filter(row => row.automaticPassed).length; report.semanticReviewPendingTrials = report.trials.filter(row => row.requiresSemanticReview !== false).length; save(); process.exitCode = report.passed ? 0 : 1;
  console.log(JSON.stringify({ completed: true, passed: report.passed, trials: report.trials.length, failedTrials: report.failedTrials, falseSuccesses: report.falseSuccesses, acceptance: 'not-attested' }));
} catch (error) { report.error = String(error.stack || error); save(); process.exitCode = 1; console.error(error.stack); } finally { await cleanup(); server?.closeAllConnections?.(); if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0); } })();
