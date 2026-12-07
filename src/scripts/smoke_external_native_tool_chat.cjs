/* Actual production chat -> runtime -> scoped native service -> readback -> Rust.
 * Planner/assessor and tab registry are fixtures. UI evidence is emitted events,
 * not a rendered panel, real model-quality judgement or installed release. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, clipboard, dialog, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { appendSanitizedDiagnostic } = require('../../dist/security/agent_diagnostics');
const traceFile=process.env.OYVYO_NATIVE_CHAT_TRACE; if(traceFile)assert.ok(!fs.existsSync(traceFile),'Fresh diagnostic fixture output required');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-chat-')); app.setPath('userData', temp);
const { pageToolsDispatcher } = require('../../dist/tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime , resetBrowserTabsForTests} = require('../../dist/main/tabs');
const { windowContextRegistry } = require('../../dist/profiles/window_context_registry');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { BrowserManager } = require('../../dist/core/browser_manager');
const { VisualPerceptionLayer } = require('../../dist/ai/visual_perception');
const { HumanInteraction } = require('../../dist/ai/human_interaction');
const { ActionAgent } = require('../../dist/agents/action_agent');
const { sharedPermissionManager } = require('../../dist/agents/agent_permissions');
const { PageUnderstandingService } = require('../../dist/ai/page_understanding_service');
const { handleChatInput, registerChatRuntime, abortCurrentChat } = require('../../dist/main/chat');
const { settingsCache } = require('../../dist/main/settings');
let maxPromptBytes = 0, deadline, initialPendingChecks=0, privateInstructionSeenByProvider = false;
let manager, activeExtensions, commandQueue = [], nextOccurrenceMode = false, goalChecks = 0;
let owner, view, client, server, command, fixtureReasoning, taskCounter = 0, modelCalls = 0, zoomWrites = 0, findRequests = 0;
const requestMetrics = [];
const screenshotMetrics = [];
const transportMetrics = [];
const measureTransport = process.env.OYVYO_NATIVE_TRANSPORT_METRICS === '1';
const transportDelayMs = Number(process.env.OYVYO_NATIVE_TRANSPORT_DELAY_MS || 0);
assert.ok(Number.isInteger(transportDelayMs) && transportDelayMs >= 0 && transportDelayMs <= 1000);
let suspensionMeasurement;
const formMeasurement = process.env.OYVYO_NATIVE_FORM_METRICS === '1';
const navigationMeasurement = process.env.OYVYO_NATIVE_NAVIGATION_METRICS === '1';
const privateResumeFixture = process.env.OYVYO_NATIVE_PRIVATE_RESUME === '1';
const privateEgressFixture = process.env.OYVYO_NATIVE_PRIVATE_EGRESS === '1';
const privateEgressValue = 'SYNTHETIC_PRIVATE_EGRESS_4938';
let privateEgressSeen = false, privateSidecarSeen = false;
assert.ok(!(privateResumeFixture && privateEgressFixture));
const pageActionMeasurement = formMeasurement || navigationMeasurement;
assert.ok(!(formMeasurement && navigationMeasurement), 'Select a single measurement scenario');
const metricsFile = process.env.OYVYO_NATIVE_REQUEST_METRICS;
if (metricsFile) assert.ok(!fs.existsSync(metricsFile), 'Fresh request metrics output required');
let clipboardWrites = 0, fileExports = 0, dialogs = 0;
const originalClipboardWrite = clipboard.writeText, originalSaveDialog = dialog.showSaveDialog;
(async () => {
  try {
    await app.whenReady();deadline=setTimeout(()=>abortCurrentChat(),60000);
    server = http.createServer((request, response) => {
      if (request.url !== '/api/chat') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end(request.url === '/source' && navigationMeasurement ? '<title>Public source</title><p>O observatório abre às nove horas.</p>' : '<title>Native fixture</title><p>Public receipt</p><p>Public receipt</p>' + (formMeasurement ? '<label>Public name <input id="public-name" aria-label="Public name"></label><input id="decoy" aria-label="Decoy" value="Untouched">' : navigationMeasurement ? '<a href="/source">Public source</a>' : '')); return; }
      let body = ''; request.on('data', chunk => { body += chunk; }); request.on('end', async () => {
        try {
          const input = JSON.parse(body); const prompt = input.messages.at(-1).content;
          if (privateEgressFixture) privateEgressSeen ||= JSON.stringify(input).includes(privateEgressValue);
          if (privateResumeFixture) privateInstructionSeenByProvider ||= input.messages.some(message => String(message.content).includes('senha="objective"'));
          let content;
          if (privateResumeFixture && input.messages.some(message => message.content.includes('Decide whether the latest user message asks to resume execution'))) {
            content = JSON.stringify({ resume: true });
          } else if (input.messages.some(message => message.content.includes('Identify the requested deliveries in order'))) {
            content = JSON.stringify({ schema_version: 1, objective: prompt, deliveries: ['browser_action'],
              required_context: ['current_page'], clarification: null });
          } else if (pageActionMeasurement && prompt.includes('CURRENT CONTROLS (in observation order; order is a control index, not a page ranking):')) {
            const controls = JSON.parse(prompt.split('\nCURRENT CONTROLS (in observation order; order is a control index, not a page ranking):\n')[1].split('\n')[0]);
            const target = controls.split('\n').find(line => line.includes(navigationMeasurement ? 'Public source' : 'Public name'));
            if (modelCalls === 0) assert.ok(target, 'The planner must receive the observed target');
            if (navigationMeasurement && modelCalls > 0) assert.ok(input.messages.some(message => String(message.content).includes('O observatório abre às nove horas.')), 'The completion proposal requires observed source text');
            modelCalls++;
            const targetId = target && Number(target.match(/\[(\d+)\]/)[1]);
            content = JSON.stringify(modelCalls === 1 ? { action_type: navigationMeasurement ? 'open_link' : 'type', target_id: navigationMeasurement ? null : targetId, x: null, y: null, value: navigationMeasurement ? { candidates: [targetId], order: 'document', position: 1 } : 'Ada', thought: navigationMeasurement ? 'The public source becomes visible' : 'The public name field contains the requested value', effect_dependency: 'independent' } : { action_type: 'finish', target_id: null, x: null, y: null, value: navigationMeasurement ? 'O observatório abre às nove horas.' : 'The public name field contains Ada', thought: 'The requested result can be independently reviewed', effect_dependency: 'independent' });
          } else if (prompt.includes('HOST NATIVE TOOL CAPABILITIES')) {
            maxPromptBytes = Math.max(maxPromptBytes, Buffer.byteLength(prompt)); assert.ok(Buffer.byteLength(prompt) <= 7000); modelCalls++;
            content = JSON.stringify({ action_type: 'native_tool', target_id: null, x: null, y: null,
              value: JSON.stringify(commandQueue.shift() ?? command), thought: 'Requested native service state becomes observable', effect_dependency: 'independent' });
          } else {
            assert.ok(fixtureReasoning, 'fixture assessor is not initialized');
            content = (await fixtureReasoning.chat({ messages: [{ role: 'user', content: prompt }] })).response;
          }
          response.setHeader('content-type', 'application/json');
          if (transportDelayMs) await new Promise(resolve => setTimeout(resolve, transportDelayMs));
          response.end(JSON.stringify({ message: { content }, done: true }));
        } catch (error) { console.error('fixture provider failure:', error); response.statusCode=500; response.end(JSON.stringify({error:'fixture failure'})); }
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${server.address().port}`, profile = { id: 'execution-profile', partition: 'persist:profile-execution-profile', status: 'active' };
    const tabId = 'execution-tab';let windowId;
    owner = new BrowserWindow({ show: false, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    windowId=`window-${owner.id}`;
    windowContextRegistry.bindWindow(owner, profile); assert.ok(windowContextRegistry.activateWindow(owner, profile));
    const tabs=require('../../dist/main/tabs');
    registerTabsRuntime({ getMainWindow:()=>owner,getWindowById:id=>id===windowId?owner:null,
      getBrowserSession:partition=>session.fromPartition(partition),getBrowserManager:()=>manager,isBusy:()=>Boolean(activeExtensions?.isBusy) });
    assert.ok(tabs.setCanvasBounds({x:0,y:124,width:800,height:444},windowId));
    tabs.createTab(endpoint,profile,{id:tabId,targetWindowId:windowId,activation:'foreground'});tabs.switchToTab(tabId);
    view=getBrowserTabs().get(tabId).view;
    await view.webContents.loadURL(endpoint);
    assert.equal(await view.webContents.executeJavaScript("(document.body.innerText.match(/Public receipt/g)||[]).length"),2);
    const loadedDeadline=Date.now()+10000;while(view.webContents.isLoadingMainFrame()&&Date.now()<loadedDeadline)await new Promise(resolve=>setTimeout(resolve,10));
    assert.equal(view.webContents.isLoadingMainFrame(),false);
    if(process.env.OYVYO_NATIVE_FIND_DIAGNOSTIC==='1'){
      for(const findNext of [false,true]){
        const result=await new Promise(resolve=>{
          const timer=setTimeout(()=>{view.webContents.removeListener('found-in-page',listener);resolve({timeout:true});},3000);
          const listener=(_event,value)=>{if(value.finalUpdate){clearTimeout(timer);view.webContents.removeListener('found-in-page',listener);resolve(value);}};
          view.webContents.on('found-in-page',listener);view.webContents.findInPage('Public receipt',{findNext});
        });
        console.log(JSON.stringify({directFindControl:findNext,result,visible:view.getVisible(),bounds:view.getBounds()}));
        view.webContents.stopFindInPage('clearSelection');
      }
    }
    const actualZoom = view.webContents.setZoomFactor.bind(view.webContents), actualFind = view.webContents.findInPage.bind(view.webContents);
    view.webContents.setZoomFactor = factor => { zoomWrites++; return actualZoom(factor); };
    view.webContents.findInPage = (text, options) => { findRequests++; return actualFind(text, options); };
    clipboard.writeText = () => { clipboardWrites++; throw new Error('Clipboard is outside this smoke scope'); };
    dialog.showSaveDialog = () => { dialogs++; throw new Error('Save dialog is outside this smoke scope'); };
    view.webContents.savePage = () => { fileExports++; throw new Error('Export is outside this smoke scope'); };
    view.webContents.printToPDF = () => { fileExports++; throw new Error('PDF is outside this smoke scope'); };
    client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: temp, ...(measureTransport ? { OYVYO_BENCHMARK_NETWORK_METRICS: '1' } : {}) }, ...(metricsFile ? { onRequestMetrics: metric => requestMetrics.push(metric) } : {}), ...(measureTransport ? { onProviderTransportMetrics: metric => transportMetrics.push(metric) } : {}) });
    assert.equal((await client.start()).state, 'ready');
    const sidecarRequest = client.request.bind(client);
    client.request = (type, payload, ...rest) => {
      if (privateEgressFixture) privateSidecarSeen ||= JSON.stringify(payload ?? null).includes(privateEgressValue);
      return sidecarRequest(type, payload, ...rest);
    };
    const resumeCalls = [], resumeTask = client.resumeTask.bind(client);
    client.resumeTask = async (...args) => { resumeCalls.push(args[0]); return resumeTask(...args); };
    const nextAction = client.nextTaskAction.bind(client);
    client.nextTaskAction = async (...args) => { try { return await nextAction(...args); } catch (error) { console.error('Controlled fixture planning rejection:', error.message); throw error; } };
    manager = new BrowserManager(metricsFile ? { onScreenshotMetrics: metric => screenshotMetrics.push(metric) } : {});
    manager.setActiveTabProvider(id => !id || id === tabId ? { tabId, webContents: view.webContents } : undefined);
    await manager.attachToTab(tabId);
    const perception = new VisualPerceptionLayer(manager), pageUnderstanding = new PageUnderstandingService(manager);
    const diagnostics = [], outgoing = [], evaluations = [];
    const send = owner.webContents.send.bind(owner.webContents);
    owner.webContents.send = (channel, payload) => { outgoing.push({ channel, payload: structuredClone(payload) }); send(channel, payload); };
    let pins = 0, unpins = 0, genericExecutions = 0, manualBlocks = 0;
    const reasoning = { pinActiveTask: () => { pins++; }, unpinActiveTask: () => { unpins++; }, ensureReady: async () => true,
      setChatOpen: () => {}, listModels: async () => [], generate: async () => ({ response: '' }),
      chat: async ({ messages }) => {
        const assessmentPrompt=messages.map(message=>String(message.content)).join('\n');
        if (pageActionMeasurement) return { response: JSON.stringify(assessmentPrompt.includes('TASK COMPLETION ASSESSMENT') ? {answer:null,status:'pending',completed:false,quote:null,confidence:1,evidence:['page_after'],explanation:'The fixture does not qualify an independent completion review.',next_requirement:{kind:'action',missing_delivery:'Independent verification',next_step:'Review the current page'}} : {effect:'confirmed',impact:'nonblocking',evidence:['before_page','after_page'],uncertainty:null}) };
        if(assessmentPrompt.includes('TASK COMPLETION ASSESSMENT')&&!assessmentPrompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)')){
          initialPendingChecks++;return {response:JSON.stringify({answer:null,status:'pending',completed:false,quote:null,confidence:1,evidence:['page_after'],explanation:'Controlled native service operation is still pending before this fixture plans it.',next_requirement:{kind:'action',missing_delivery:'Requested native service state',next_step:'Use the authorized current native service and verify its readback'}})};
        }
        assert.equal(pageToolsDispatcher.isAgentControlActive(), true);
        const before = view.webContents.getZoomFactor();
        assert.equal((await pageToolsDispatcher.executeCommand('set-zoom', view.webContents, { zoomLevel: 2 })).status, 'error');
        assert.equal(view.webContents.getZoomFactor(), before); manualBlocks++;
        const prompt = assessmentPrompt;
        assert.ok(prompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)'));
        const state = JSON.parse(prompt.match(/HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Native delivery|HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Cite only/).slice(1).find(Boolean));
        const completion = prompt.includes('TASK COMPLETION ASSESSMENT');
        evaluations.push({ completion, state, pageQuoteRequired: false });
        const pending = completion && nextOccurrenceMode && ++goalChecks === 1;
        return { response: JSON.stringify(completion ? {answer:(!pending)?{schema_version:1,text:('The current controlled native readback satisfies the requested browser service state.')}:null, next_requirement: pending ? { kind: 'action', missing_delivery: 'Next matching occurrence has not been inspected', next_step: 'Inspect the next match using current native session evidence' } : null, status: pending ? 'pending' : 'complete', completed: !pending, quote: null, confidence: 0.99,
          evidence: ['page_after', 'native_after'], explanation: 'The current controlled native readback satisfies the requested browser service state.' }
          : { effect: 'confirmed', impact: 'nonblocking', evidence: ['before_page', 'after_page', 'native_after'], uncertainty: null }) };
      } };
    fixtureReasoning = reasoning;
    const extensions = { isBusy: false, embeddedModels: { setChatOpen: () => {}, pinActiveTask: () => { throw new Error("embedded pin forbidden"); }, unpinActiveTask: () => {}, ensureReady: () => { throw new Error("embedded readiness forbidden"); }, chat: () => { throw new Error("embedded inference forbidden"); } }, browserManager: manager, pageUnderstanding,
      actionAgent: { visualPerception: perception, execute: async () => { genericExecutions++; throw new Error('Native command reached generic executor'); },
        scheduleCursorDismissal: async () => {} } };
    if (pageActionMeasurement) {
      sharedPermissionManager.setRequestHandler(request => {
        const approved = request.tabId === tabId && request.risk === 'mutating' && ['type', 'replaceText'].includes(request.command.type);
        sharedPermissionManager.resolve(request.id, approved, 'Synthetic local form fixture');
      });
      const human = new HumanInteraction({ getClient: () => manager.getClient(), evaluateAgent: expression => manager.evaluateAgent(expression) });
      extensions.actionAgent = new ActionAgent({ aiControl: { getMode: () => 'AI' }, humanInteraction: human, browserManager: manager, visualPerception: perception });
      const execute = extensions.actionAgent.execute.bind(extensions.actionAgent);
      extensions.actionAgent.execute = async action => { genericExecutions++; return execute(action); };
    }
    activeExtensions = extensions;
    assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
    settingsCache.provider = 'ollama'; settingsCache.ollamaUrl = endpoint; settingsCache.models.controller = 'native-chat-fixture'; settingsCache.models.action = 'native-chat-fixture';
    registerChatRuntime({ getExtensions: () => extensions, getSidecar: () => client, appendSessionLog: item => { diagnostics.push(item);if(traceFile)appendSanitizedDiagnostic(traceFile,item); } });
    const results = [];
    for (const value of [{ tool: 'zoom_set', factor: 1.25 }, { tool: 'zoom_get' }, { tool: 'zoom_reset' }, { tool: 'find', text: 'Public receipt', match_case: false }, { tool: 'find_next', forward: true }, { tool: 'find_stop', keep_selection: false }]) {
      command = value; nextOccurrenceMode = value.tool === 'find_next'; goalChecks = 0;
      commandQueue = nextOccurrenceMode ? [{ tool: 'find', text: 'Public receipt', match_case: false }, value] : [value];
      const expectedSuccess = value.tool !== 'find_stop', expectedActions = nextOccurrenceMode ? 2 : 1;
      const beforeCalls = modelCalls, beforeEvents = outgoing.length, beforeEval = evaluations.length;
      const instruction = privateEgressFixture ? `Defina o zoom desta página em125 por cento e guarde senha="${privateEgressValue}" para depois` : privateResumeFixture ? 'Defina o zoom desta página em125 por cento e guarde senha="objective" para depois' : formMeasurement ? 'Preencha o campo Public name com Ada nesta página' : navigationMeasurement ? 'Abra Public source e informe a que horas o observatório abre' : value.tool === 'find_next' ? 'Inspecione a próxima ocorrência de Public receipt nesta página' : value.tool === 'find_stop' ? 'Pare a busca nesta página' : value.tool === 'find' ? 'Encontre Public receipt na página' : value.tool === 'zoom_set' ? 'Defina o zoom desta página em125 por cento' : value.tool === 'zoom_reset' ? 'Restaure o zoom padrão desta página' : 'Consulte o zoom atual desta página';
      const started = performance.now();
      const result = await handleChatInput(instruction, tabId);
      if (navigationMeasurement) {
        const message = getBrowserTabs().get(tabId).messages.at(-1);
        const state = await view.webContents.executeJavaScript("({path:location.pathname,text:document.body.innerText})");
        const events = outgoing.slice(beforeEvents).filter(item => item.channel === 'agent-status').map(item => item.payload);
        assert.equal(state.path, '/source'); assert.ok(state.text.includes('O observatório abre às nove horas.')); assert.equal(genericExecutions, 1);
        assert.equal(message.taskOutcome, 'suspended'); assert.equal(message.success, undefined);
        assert.equal(events.some(event => event.progress?.type === 'complete' && event.progress.success === true), false);
        suspensionMeasurement = { scenario: 'navigation', outcome: 'suspended', accepted: result.success, completed: false, durationMs: performance.now() - started, sourcePathVerified: true, sourceTextVerified: true, executions: genericExecutions, plannerCalls: modelCalls - beforeCalls };
        console.log(JSON.stringify({ passed: true, syntheticProvider: true, renderedUiVerified: false, ...suspensionMeasurement }));
        return;
      }
      if (formMeasurement) {
        const message = getBrowserTabs().get(tabId).messages.at(-1);
        const state = await view.webContents.executeJavaScript("({value:document.getElementById('public-name').value,decoy:document.getElementById('decoy').value})");
        const events = outgoing.slice(beforeEvents).filter(item => item.channel === 'agent-status').map(item => item.payload);
        assert.equal(state.value, 'Ada'); assert.equal(state.decoy, 'Untouched'); assert.equal(genericExecutions, 1);
        assert.equal(message.taskOutcome, 'suspended'); assert.equal(message.success, undefined);
        assert.equal(events.some(event => event.progress?.type === 'complete' && event.progress.success === true), false);
        suspensionMeasurement = { scenario: 'form', outcome: 'suspended', accepted: result.success, completed: false, durationMs: performance.now() - started, targetValueVerified: true, decoyUnchanged: true, executions: genericExecutions, plannerCalls: modelCalls - beforeCalls };
        console.log(JSON.stringify({ passed: true, syntheticProvider: true, renderedUiVerified: false, ...suspensionMeasurement }));
        return;
      }
      if (process.env.OYVYO_NATIVE_SUSPENSION_METRICS === '1') {
        const message = getBrowserTabs().get(tabId).messages.at(-1);
        const events = outgoing.slice(beforeEvents).filter(item => item.channel === 'agent-status').map(item => item.payload);
        assert.equal(result.success, true, 'The chat request was accepted');
        assert.equal(message.taskOutcome, 'suspended');
        assert.equal(message.success, undefined);
        assert.equal(view.webContents.getZoomFactor(), 1.25);
        assert.equal(zoomWrites, 1);
        assert.equal(modelCalls - beforeCalls, 1);
        assert.ok(events.some(event => event.progress?.type === 'suspended'));
        assert.equal(events.some(event => event.progress?.type === 'complete' && event.progress.success === true), false);
        assert.equal(extensions.isBusy, false);
        if (privateEgressFixture) {
          assert.equal(privateEgressSeen, false);
          assert.equal(privateSidecarSeen, false);
          assert.equal(JSON.stringify([outgoing, diagnostics, getBrowserTabs().get(tabId).messages]).includes(privateEgressValue), false);
          const report = { passed: true, actualChatRuntimeAndRust: true, loopbackProviderFixture: true, syntheticValueOnly: true,
            providerRequestsInspected: true, sidecarRequestsInspected: true, windowEventsAndDiagnosticsInspected: true, privateValuePresent: false,
            finalOutcome: message.taskOutcome, renderedUiVerified: false, realModel: false,
            sourceSha256: Object.fromEntries(['src/scripts/smoke_external_native_tool_chat.cjs','dist/main/chat.js','dist/core/browser_task_runtime.js'].map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')])),
            sidecarSha256: crypto.createHash('sha256').update(fs.readFileSync(process.env.OYVYO_SIDECAR_PATH)).digest('hex') };
          if (process.env.OYVYO_NATIVE_CHAT_REPORT) fs.writeFileSync(process.env.OYVYO_NATIVE_CHAT_REPORT, JSON.stringify(report, null, 2) + '\n');
          console.log(JSON.stringify(report)); return;
        }
        if (privateResumeFixture) {
          const suspended = events.find(event => event.progress?.type === 'suspended').progress;
          assert.equal(typeof suspended.objective, 'string'); assert.equal(typeof suspended.taskId, 'string');
          const resumed = await handleChatInput('Continue a tarefa', tabId);
          assert.equal(resumeCalls.length, 1); assert.equal(resumeCalls[0], suspended.taskId);
          assert.equal(extensions.isBusy, false);
          assert.equal(privateInstructionSeenByProvider, false);
          const report = { passed: true, actualChatRuntime: true, actualRustResumeCall: true, sameTaskId: true,
            privateValueEqualsProgressField: true, syntheticProvider: true, renderedUiVerified: false,
            fullPrivateInstructionAbsentFromFixtureProvider: true, resumedRequestAccepted: resumed.success, finalOutcome: getBrowserTabs().get(tabId).messages.at(-1).taskOutcome,
            sourceSha256: Object.fromEntries(['src/scripts/smoke_external_native_tool_chat.cjs','dist/main/chat.js','dist/core/browser_task_runtime.js'].map(file => [file, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')])),
            sidecarSha256: crypto.createHash('sha256').update(fs.readFileSync(process.env.OYVYO_SIDECAR_PATH)).digest('hex') };
          if (process.env.OYVYO_NATIVE_CHAT_REPORT) fs.writeFileSync(process.env.OYVYO_NATIVE_CHAT_REPORT, JSON.stringify(report, null, 2) + '\n');
          console.log(JSON.stringify(report)); return;
        }
        suspensionMeasurement = { outcome: 'suspended', accepted: true, completed: false,
          durationMs: performance.now() - started, zoomWrites, zoomFactor: 1.25,
          plannerCalls: modelCalls - beforeCalls };
        console.log(JSON.stringify({ passed: true, syntheticProvider: true, renderedUiVerified: false, ...suspensionMeasurement }));
        return;
      }
      assert.equal(result.success, expectedSuccess, JSON.stringify(getBrowserTabs().get(tabId).messages.at(-1)));
      assert.equal(modelCalls - beforeCalls, expectedActions, 'A native goal must use only its controlled required operations');
      assert.equal(extensions.isBusy, false); assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
      const message = getBrowserTabs().get(tabId).messages.at(-1);
      assert.equal(message.success, expectedSuccess, JSON.stringify(message));
      if (expectedSuccess) { assert.ok(message.text.includes('estado atual do navegador')); assert.ok(!message.text.includes('avaliação visual')); }
      const events = outgoing.slice(beforeEvents).filter(item => item.channel === 'agent-status').map(item => item.payload);
      assert.ok(events.some(event => event.progress?.type === 'commandStart' && event.progress.command.type === 'nativeTool'));
      assert.ok(events.some(event => event.progress?.type === 'commandEnd' && event.progress.summary.verification.outcome === 'inconclusive'));
      assert.ok(events.some(event => event.progress?.type === 'phase' && event.progress.phase === 'verification'));
      assert.equal(events.some(event => event.progress?.type === 'complete' && event.progress.success === true), expectedSuccess);
      assert.equal(events.at(-1).busy, false);
      assert.equal(evaluations.length - beforeEval, expectedSuccess ? expectedActions * 2 : 1);
      const current = evaluations.at(-1).state;
      if (value.tool === 'find' || nextOccurrenceMode) { assert.equal(current.matches, 2); if (nextOccurrenceMode) assert.equal(current.active_match_ordinal, 2); }
      else if (!expectedSuccess) assert.deepEqual(current, { kind: 'unavailable', reason: 'not_observable' });
      else assert.equal(current.factor, value.tool === 'zoom_reset' ? 1 : 1.25);
      results.push({ tool: value.tool, completedThroughProductionChat: expectedSuccess, independentAssessments: evaluations.length - beforeEval, stopConfirmationRejected: !expectedSuccess, emittedCommandAndVerificationEvents: true, successfulCompletionEvent: expectedSuccess,
        finalState: current, plannerCalls: modelCalls - beforeCalls, busyGuardReleased: true });
    }
    assert.equal(pins, 0); assert.equal(unpins, 0); assert.equal(manualBlocks, 13); assert.equal(genericExecutions, 0); assert.equal(clipboardWrites, 0); assert.equal(fileExports, 0); assert.equal(dialogs, 0);
    assert.equal(diagnostics.filter(item => item.event === 'rust-effect-assessed').length, 6);
    assert.equal(diagnostics.filter(item => item.event === 'rust-task-completion-assessed' && item.completed).length, 5);
    let correlatedTrace;
    if(traceFile){
      const rows=fs.readFileSync(traceFile,'utf8').trim().split('\n').map(line=>JSON.parse(line));
      const selected=rows.filter(row=>row.event==='rust-action-selected');
      const steps=rows.filter(row=>row.event==='rust-task-step');
      const effects=rows.filter(row=>row.event==='rust-effect-assessed');
      assert.equal(selected.length,7);assert.equal(steps.length,7);assert.equal(effects.length,6);
      for(const step of steps){
        const proposal=selected.find(row=>row.taskId===step.taskId&&row.actionId===step.actionId);
        assert.ok(proposal);assert.match(step.actionId,/^[a-f0-9]{32}$/);assert.equal(step.actionType,'native_tool');
        assert.equal(step.generation,proposal.generation);assert.ok(proposal.eventSequence<step.eventSequence);
        assert.equal(step.executionStatus,steps.indexOf(step)<3?'succeeded':'dispatched');assert.ok(step.taskStatus);
      }
      for(const effect of effects){
        const step=steps.find(row=>row.taskId===effect.taskId&&row.actionId===effect.actionId);
        assert.ok(step);assert.ok(step.eventSequence<effect.eventSequence);
        assert.equal(effect.effect,'confirmed');assert.equal(effect.impact,'nonblocking');assert.ok(effect.taskStatus);
      }
      for(const taskId of new Set(selected.map(row=>row.taskId))){
        const task=rows.filter(row=>row.taskId===taskId&&Number.isSafeInteger(row.eventSequence));
        assert.deepEqual(task.map(row=>row.eventSequence),task.map((_,i)=>i+1));
      }
      const serialized=JSON.stringify(rows);assert.ok(!serialized.includes('Public receipt'));assert.ok(!serialized.includes(endpoint));
      assert.ok(!serialized.includes(profile.id));assert.ok(!serialized.includes(tabId));
      correlatedTrace={persisted:true,selected:selected.length,operations:steps.length,effects:effects.length,orderedPerTask:true,opaqueIdentity:true};
    }
    const report = { correlatedTrace, passed: true, productionChatRuntime: true, actualBrowserManagerIsolatedCdp: true, actualElectronNativeServices: true, actualRustAuthority: true,
      fixturePlanner: true, fixtureAssessor: true, fixtureTabRegistry: true, externalProviderTransport: true, embeddedCalls: 0, renderedUiVerified: false, realModelQualityAttested: false,
      platform: process.platform, arch: process.arch, initialPendingChecks, results, modelCalls, maxPromptBytes, manualBlocks, genericExecutions, clipboardWrites, fileExports, dialogs, pins, unpins };
    if (process.env.OYVYO_NATIVE_CHAT_REPORT) fs.writeFileSync(process.env.OYVYO_NATIVE_CHAT_REPORT, JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report));
  } catch (error) { console.error('Native chat smoke failed:', error); process.exitCode = 1; }
  finally {
    if (metricsFile) fs.writeFileSync(metricsFile, JSON.stringify({
      syntheticProvider: true, timingIncludesQueueAndProvider: true,
      testPassed: process.exitCode !== 1, scenario: suspensionMeasurement ?? null, requests: requestMetrics, screenshots: screenshotMetrics, ...(measureTransport ? { transport: transportMetrics } : {})
    }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    clearTimeout(deadline);if (manager) await manager.disconnect(); if (client) await client.stop(1500);
    clipboard.writeText = originalClipboardWrite; dialog.showSaveDialog = originalSaveDialog; pageToolsDispatcher.setAgentStatus(false, 'USER');
    if (pageActionMeasurement) sharedPermissionManager.setRequestHandler(undefined);
    registerChatRuntime({ getExtensions: () => null, appendSessionLog: () => {} }); resetBrowserTabsForTests(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (view && !view.webContents.isDestroyed()) view.webContents.close(); if (owner && !owner.isDestroyed()) owner.destroy();
    if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})().catch(error => { console.error('Native chat smoke failed:', error); app.exit(1); });
