/* Production chat -> runtime -> authorized PDF service -> fresh file readback -> Rust.
 * Synthetic mode fixtures the planner/assessor. Real-provider mode uses OpenAI with the same
 * synthetic page and controlled save consent. UI evidence is emitted events, not a rendered panel
 * or installed release. */
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const { app, BrowserWindow, WebContentsView, clipboard, dialog, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const realOpenAI = process.env.OYVYO_NATIVE_REAL_OPENAI === '1';
const cancelPdfDialog = process.env.OYVYO_NATIVE_CANCEL_PDF_DIALOG === '1';
const pdfServiceUnavailable = process.env.OYVYO_NATIVE_PDF_SERVICE_UNAVAILABLE === '1';
assert.ok(!(cancelPdfDialog && pdfServiceUnavailable), 'Select one native PDF failure mode per run');
const providerCalls = [];
let fixtureProviderCalls = 0;
if (realOpenAI) assert.ok(process.env.OYVYO_NATIVE_CREDENTIAL_SOURCE, 'Real OpenAI evaluation requires an encrypted credential source');
assert.ok(process.env.OYVYO_PDF_TASK_REPORT_DIR);const reportDir=path.resolve(process.env.OYVYO_PDF_TASK_REPORT_DIR);fs.mkdirSync(reportDir,{recursive:true});assert.ok(!fs.existsSync(path.join(reportDir,'frozen-before-run.json')));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-chat-')); app.setPath('userData', temp);
const { pageToolsDispatcher } = require('../../dist/tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime , resetBrowserTabsForTests} = require('../../dist/main/tabs');
const { windowContextRegistry } = require('../../dist/profiles/window_context_registry');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { BrowserManager } = require('../../dist/core/browser_manager');
const { VisualPerceptionLayer } = require('../../dist/ai/visual_perception');
const { PageUnderstandingService } = require('../../dist/ai/page_understanding_service');
const { handleChatInput, registerChatRuntime,abortCurrentChat } = require('../../dist/main/chat');
const {sharedPermissionManager}=require('../../dist/agents/agent_permissions');
const { settingsCache, loadApiKeys } = require('../../dist/main/settings');
const { providerCredentialEnvironment } = require('../../dist/security/provider_credentials');
let maxPromptBytes = 0;
let debug={},initialPendingChecks=0,unavailableCapabilityObservations=0;
let manager, activeExtensions, commandQueue = [], nextOccurrenceMode = false, goalChecks = 0;
let owner, view, client, server, command, taskCounter = 0, modelCalls = 0, zoomWrites = 0, findRequests = 0;
let clipboardWrites = 0, fileExports = 0, dialogs = 0, approvalRequests=0;
const destination=path.join(temp,'selected.pdf'),sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,process.env.OYVYO_SIDECAR_PATH,'src/core/browser_task_runtime.ts','src/tools/page_tools_dispatcher.ts','src/tools/native_file_delivery.ts','src/tools/native_tool_readback.ts','src/security/agent_context_privacy.ts','src/security/agent_action_destination.ts','src/agents/agent_permissions.ts','src/ui/i18n.tsx','src/main/chat.ts','src/core/rust_sidecar_client.ts','src/security/provider_credentials.ts','dist/core/browser_task_runtime.js','dist/tools/page_tools_dispatcher.js','dist/tools/native_file_delivery.js','dist/tools/native_tool_readback.js','dist/security/agent_context_privacy.js','dist/security/agent_action_destination.js','dist/agents/agent_permissions.js','dist/security/provider_credentials.js','dist/ui/i18n.js','dist/main/chat.js','dist/core/rust_sidecar_client.js','src/main/tabs.ts','dist/main/tabs.js','src/core/browser_manager.ts','dist/core/browser_manager.js','src/tools/native_export_capture.ts','dist/tools/native_export_capture.js','src/core/bounded_capture.ts','dist/core/bounded_capture.js','src/main/agent_shutdown_barrier.ts','dist/main/agent_shutdown_barrier.js','/opt/homebrew/bin/pdfinfo','/opt/homebrew/bin/pdftotext'];
const frozen=Object.fromEntries(files.map(p=>[path.isAbsolute(p)&&p.startsWith(process.cwd()+path.sep)?path.relative(process.cwd(),p):p,sha(p)]));fs.writeFileSync(path.join(reportDir,'frozen-before-run.json'),JSON.stringify(frozen,null,2)+'\n');
const originalClipboardWrite = clipboard.writeText, originalSaveDialog = dialog.showSaveDialog;
(async () => {
  try {
    await app.whenReady();
    if (realOpenAI) {
      const credentialSource = path.resolve(process.env.OYVYO_NATIVE_CREDENTIAL_SOURCE);
      assert.notEqual(path.dirname(credentialSource), temp, 'Credential source must be outside the isolated profile');
      const isolatedCredentials = path.join(temp, 'api-keys.json');
      fs.copyFileSync(credentialSource, isolatedCredentials, fs.constants.COPYFILE_EXCL);
      if (process.platform !== 'win32') fs.chmodSync(isolatedCredentials, 0o600);
      assert.equal(await loadApiKeys(), true, 'Encrypted provider credentials must decrypt in the isolated profile');
      assert.ok(settingsCache.openaiApiKey, 'The isolated profile must contain a stored OpenAI key');
    }
    server = http.createServer((request, response) => {
      if (request.url !== '/api/chat') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end('<title>Native fixture</title><p>Public receipt</p><p>Public receipt</p>'); return; }
      if (realOpenAI) { fixtureProviderCalls++; response.writeHead(503, { 'content-type': 'application/json' }); response.end('{"error":"fixture provider disabled in real-model mode"}'); return; }
      let body = ''; request.on('data', chunk => { body += chunk; }); request.on('end', () => {
        const input = JSON.parse(body); const prompt = input.messages.at(-1).content; assert.ok(prompt.includes('HOST NATIVE TOOL CAPABILITIES'));
        maxPromptBytes = Math.max(maxPromptBytes, Buffer.byteLength(prompt)); assert.ok(Buffer.byteLength(prompt) <= 7000); modelCalls++;
        response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ message: { content: JSON.stringify({ action_type: 'native_tool', target_id: null, x: null, y: null,
          value: JSON.stringify(commandQueue.shift() ?? command), thought: 'Requested native service state becomes observable', effect_dependency: 'independent' }) }, done: true }));
      });
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const endpoint = `http://127.0.0.1:${server.address().port}`, profile = { id: 'execution-profile', partition: 'persist:profile-execution-profile', status: 'active' };
    const tabId = 'execution-tab';let windowId;
    owner = new BrowserWindow({ show: false, webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    windowId=`window-${owner.id}`;
    windowContextRegistry.bindWindow(owner,profile);assert.ok(windowContextRegistry.activateWindow(owner,profile));
    const tabs=require('../../dist/main/tabs');
    registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===windowId?owner:null,getBrowserSession:p=>session.fromPartition(p),getBrowserManager:()=>manager,isBusy:()=>Boolean(activeExtensions?.isBusy)});
    tabs.createTab(endpoint,profile,{id:tabId,targetWindowId:windowId,activation:'foreground'});tabs.switchToTab(tabId);view=getBrowserTabs().get(tabId).view;
    const loadedDeadline=Date.now()+10000;while(view.webContents.isLoadingMainFrame()&&Date.now()<loadedDeadline)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(view.webContents.isLoadingMainFrame(),false);
    const actualZoom = view.webContents.setZoomFactor.bind(view.webContents), actualFind = view.webContents.findInPage.bind(view.webContents);
    view.webContents.setZoomFactor = factor => { zoomWrites++; return actualZoom(factor); };
    view.webContents.findInPage = (text, options) => { findRequests++; return actualFind(text, options); };
    clipboard.writeText = () => { clipboardWrites++; throw new Error('Clipboard is outside this smoke scope'); };
    dialog.showSaveDialog = async () => { dialogs++; return cancelPdfDialog ? { canceled: true } : {canceled:false,filePath:destination}; };
    view.webContents.savePage = () => { fileExports++; throw new Error('Export is outside this smoke scope'); };
    const nativePrint=view.webContents.printToPDF.bind(view.webContents);view.webContents.printToPDF = options => { fileExports++; return nativePrint(options); };
    sharedPermissionManager.setRequestHandler(request=>{approvalRequests++;assert.equal(request.risk,'sensitive');assert.equal(request.command.data.tool,'save_pdf');assert.equal(request.transferPurpose,'file_export');sharedPermissionManager.resolve(request.id,true);});
    client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH),
      env: { ...process.env, ...(realOpenAI ? { OYVYO_BENCHMARK_NETWORK_METRICS: '1' } : {}),
        ...providerCredentialEnvironment(settingsCache), OYVYO_USER_DATA_DIR: temp },
      ...(realOpenAI ? { onProviderTransportMetrics: metric => providerCalls.push({ outcome: metric.outcome,
        durationMs: metric.durationMs, requestBodyBytes: metric.requestBodyBytes ?? null,
        responseBodyBytes: metric.responseBodyBytes ?? null, imageCount: metric.imageCount ?? 0 }) } : {}) });
    assert.equal((await client.start()).state, 'ready');
    const nextAction = client.nextTaskAction.bind(client);
    client.nextTaskAction = async (...args) => { try { return await nextAction(...args); } catch (error) { console.error('Controlled fixture planning rejection:', error.message); throw error; } };
    manager = new BrowserManager();
    manager.setActiveTabProvider(id => !id || id === tabId ? { tabId, webContents: view.webContents } : undefined);
    await manager.attachToTab(tabId);
    const perception = new VisualPerceptionLayer(manager), pageUnderstanding = new PageUnderstandingService(manager);
    if (pdfServiceUnavailable) {
      const prepare = pageToolsDispatcher.prepareTaskToolContext.bind(pageToolsDispatcher);
      pageToolsDispatcher.prepareTaskToolContext = (...args) => {
        const context = prepare(...args);
        let found = false;
        const capabilities = context.capabilities.map(capability => {
          if (capability.tool !== 'save_pdf') return capability;
          found = true;
          return { ...capability, available: false, reason: 'service_unavailable' };
        });
        if (found) unavailableCapabilityObservations++;
        return { ...context, capabilities };
      };
    }
    const diagnostics = [], outgoing = [], evaluations = [];debug={diagnostics,outgoing,evaluations,executions:[]};
    const nativeExecute=pageToolsDispatcher.executeTaskTool.bind(pageToolsDispatcher);pageToolsDispatcher.executeTaskTool=async request=>{try{const result=await nativeExecute(request);debug.executions.push(result);return result;}catch(error){debug.executions.push({error:String(error.stack||error)});throw error;}};
    const send = owner.webContents.send.bind(owner.webContents);
    owner.webContents.send = (channel, payload) => { outgoing.push({ channel, payload: structuredClone(payload) }); send(channel, payload); };
    let pins = 0, unpins = 0, genericExecutions = 0, manualBlocks = 0;
    const reasoning = { pinActiveTask: () => { pins++; }, unpinActiveTask: () => { unpins++; }, ensureReady: async () => true,
      setChatOpen: () => {}, listModels: async () => [], generate: async () => ({ response: '' }),
      chat: async ({ messages }) => {
        const firstPrompt=messages[0].content;
        if ((cancelPdfDialog || pdfServiceUnavailable) && firstPrompt.includes('Verify the consequence of one browser action')) {
          return { response: JSON.stringify({ effect: 'uncertain', impact: 'nonblocking', evidence: ['before_page', 'after_page'],
            uncertainty: cancelPdfDialog ? 'The native save dialog was canceled; no file delivery was observed.' : 'PDF export capability is unavailable; no native export was dispatched.' }) };
        }
        if(firstPrompt.includes('TASK COMPLETION ASSESSMENT') && !firstPrompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)')){
          initialPendingChecks++;return {response:JSON.stringify({answer:null,next_requirement:{kind:'action',missing_delivery:'Requested PDF file has not been delivered',next_step:'Use authorized native PDF export and independently read the selected file'},status:'pending',completed:false,quote:null,confidence:.99,evidence:['page_after'],explanation:'Current public page is available; no file-delivery evidence has been observed.'})};
        }
        assert.equal(pageToolsDispatcher.isAgentControlActive(), true);
        assert.equal((await pageToolsDispatcher.executeCommand('print-to-pdf',view.webContents)).status,'error');
        const before = view.webContents.getZoomFactor();
        assert.equal((await pageToolsDispatcher.executeCommand('set-zoom', view.webContents, { zoomLevel: 2 })).status, 'error');
        assert.equal(view.webContents.getZoomFactor(), before); manualBlocks++;
        const prompt = messages[0].content;
        assert.ok(prompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)'));
        const state = JSON.parse(prompt.match(/HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Native delivery|HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Cite only/).slice(1).find(Boolean));
        assert.equal(state.kind,'pdf_file');assert.ok(state.bytes>8);assert.equal(state.delivered,true);assert.equal(state.sha256,undefined);assert.ok(!prompt.includes(destination));
        const completion = prompt.includes('TASK COMPLETION ASSESSMENT');
        evaluations.push({ completion, state, pageQuoteRequired: false });
        const pending = completion && nextOccurrenceMode && ++goalChecks === 1;
        return { response: JSON.stringify(completion ? {answer:(!pending)?{schema_version:1,text:('O PDF solicitado foi salvo e conferido.')}:null, next_requirement: pending ? { kind: 'action', missing_delivery: 'Next matching occurrence has not been inspected', next_step: 'Inspect the next match using current native session evidence' } : null, status: pending ? 'pending' : 'complete', completed: !pending, quote: null, confidence: 0.99,
          evidence: ['page_after', 'native_after'], explanation: 'O PDF solicitado foi salvo e conferido.' }
          : { effect: 'confirmed', impact: 'nonblocking', evidence: ['before_page', 'after_page', 'native_after'], uncertainty: null }) };
      } };
    const extensions = { isBusy: false, embeddedModels: reasoning, browserManager: manager, pageUnderstanding,
      actionAgent: { visualPerception: perception, execute: async () => { genericExecutions++; throw new Error('Native command reached generic executor'); },
        scheduleCursorDismissal: async () => {} } };
    activeExtensions = extensions;
    assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
    settingsCache.provider = realOpenAI ? 'openai' : 'ollama'; settingsCache.ollamaUrl = endpoint;
    settingsCache.models.controller = realOpenAI ? 'gpt-5-mini' : 'native-chat-fixture';
    settingsCache.models.planning = settingsCache.models.controller; settingsCache.models.action = settingsCache.models.controller;
    settingsCache.models.perception = settingsCache.models.controller;
    registerChatRuntime({ operationalCheckpointsEnabled:true, getExtensions: () => extensions, getSidecar: () => client, appendSessionLog: item => {diagnostics.push(item);fs.writeFileSync(path.join(reportDir,'progress.json'),JSON.stringify({modelCalls,dialogs,fileExports,approvalRequests,initialPendingChecks,diagnostics},null,2)+'\n');} });
    const results = [];
    for (const value of [{ tool: 'save_pdf', landscape:false, print_background:true }]) {
      command = value; nextOccurrenceMode = value.tool === 'find_next'; goalChecks = 0;
      commandQueue = nextOccurrenceMode ? [{ tool: 'find', text: 'Public receipt', match_case: false }, value] : [value];
      const expectedSuccess = value.tool !== 'find_stop' && !cancelPdfDialog && !pdfServiceUnavailable, expectedActions = nextOccurrenceMode ? 2 : 1;
      const beforeCalls = modelCalls, beforeProviderCalls = providerCalls.length, beforeEvents = outgoing.length, beforeEval = evaluations.length;
      const instruction = 'Salve a página atual como PDF';
      const taskDeadline=setTimeout(()=>abortCurrentChat(windowId),20000);let result;try{result=await handleChatInput(instruction,tabId);}finally{clearTimeout(taskDeadline);}
      assert.equal(result.success, expectedSuccess, JSON.stringify(getBrowserTabs().get(tabId).messages.at(-1)));
      if (realOpenAI) assert.ok(providerCalls.slice(beforeProviderCalls).some(metric => metric.outcome === 'ok'), 'A native goal must receive a successful response from the configured provider');
      else assert.equal(modelCalls - beforeCalls, expectedActions, 'A native goal must use only its controlled required operations');
      assert.equal(extensions.isBusy, false); assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
      const message = getBrowserTabs().get(tabId).messages.at(-1);
      assert.equal(message.success, expectedSuccess);
      if (expectedSuccess) { assert.ok(message.text.includes('O PDF solicitado foi salvo e conferido.')); assert.ok(!message.text.includes('avaliação visual')); }
      if (cancelPdfDialog) {
        assert.equal(message.success, false);
        assert.ok(!message.text.includes('O PDF solicitado foi salvo e conferido.'));
        assert.ok(debug.executions.some(execution => execution.executionStatus === 'cancelled' && execution.reason === 'native_execution_cancelled'));
        assert.equal(fs.existsSync(destination), false);
      }
      if (pdfServiceUnavailable) {
        assert.equal(message.success, false);
        assert.ok(!message.text.includes('O PDF solicitado foi salvo e conferido.'));
        assert.equal(dialogs, 0); assert.equal(fileExports, 0); assert.equal(fs.existsSync(destination), false);
      }
      const events = outgoing.slice(beforeEvents).filter(item => item.channel === 'agent-status').map(item => item.payload);
      if (pdfServiceUnavailable) {
        assert.equal(events.some(event => event.progress?.type === 'commandStart' && event.progress.command.type === 'nativeTool'), false);
        assert.ok(unavailableCapabilityObservations > 0);
        assert.equal(debug.executions.length, 0);
      } else {
        assert.ok(events.some(event => event.progress?.type === 'commandStart' && event.progress.command.type === 'nativeTool'));
        assert.ok(events.some(event => event.progress?.type === 'commandEnd' && event.progress.summary.verification.outcome === 'inconclusive'));
        assert.ok(events.some(event => event.progress?.type === 'phase' && event.progress.phase === 'verification'));
      }
      assert.equal(events.some(event => event.progress?.type === 'complete' && event.progress.success === true), expectedSuccess);
      assert.equal(events.at(-1).busy, false);
      if (!cancelPdfDialog && !pdfServiceUnavailable) assert.equal(evaluations.length - beforeEval, expectedSuccess ? expectedActions * 2 : 1);
      const current = evaluations.at(-1)?.state ?? { kind: 'unavailable', reason: 'not_observable' };
      if (value.tool === 'find' || nextOccurrenceMode) { assert.equal(current.matches, 2); if (nextOccurrenceMode) assert.equal(current.active_match_ordinal, 2); }
      else if (!expectedSuccess) assert.deepEqual(current, { kind: 'unavailable', reason: 'not_observable' });
      else assert.equal(current.kind,'pdf_file');
      results.push({ tool: value.tool, chatReturnedSuccess: expectedSuccess,nativeGoalAssessmentAccepted:expectedSuccess,renderedReplyAcknowledged:false,durableTerminalCompletionAttested:false, independentAssessments: evaluations.length - beforeEval, failedOutcomeNotMarkedSuccessful: !expectedSuccess, emittedCommandAndVerificationEvents: !pdfServiceUnavailable, successfulCompletionEvent: expectedSuccess,
        finalState: current, plannerCalls: realOpenAI ? providerCalls.length - beforeProviderCalls : modelCalls - beforeCalls, busyGuardReleased: true });
    }
    assert.equal(pins,unpins);assert.equal(manualBlocks,cancelPdfDialog||pdfServiceUnavailable?0:2);assert.equal(genericExecutions,0);assert.equal(clipboardWrites,0);assert.equal(fileExports,cancelPdfDialog||pdfServiceUnavailable ? 0 : 1);assert.equal(dialogs,pdfServiceUnavailable?0:1);assert.equal(approvalRequests,pdfServiceUnavailable?0:1);
    if (realOpenAI) { assert.ok(providerCalls.some(metric => metric.outcome === 'ok'), 'Real OpenAI provider must return a successful response'); assert.equal(fixtureProviderCalls, 0, 'No fixture model response is allowed in real-provider mode'); }
    assert.equal(diagnostics.filter(item=>item.event==='rust-effect-assessed').length,pdfServiceUnavailable?0:1);
    assert.equal(diagnostics.filter(item=>item.event==='rust-task-completion-assessed'&&item.completed).length,cancelPdfDialog||pdfServiceUnavailable ? 0 : 1);
    let info=null, text=null;
    if (!cancelPdfDialog && !pdfServiceUnavailable) {
      info=execFileSync('/opt/homebrew/bin/pdfinfo',[destination],{encoding:'utf8'});text=execFileSync('/opt/homebrew/bin/pdftotext',[destination,'-'],{encoding:'utf8'});
      assert.match(info,/Pages:\s+[1-9]/);assert.ok(text.includes('Public receipt'));
      fs.copyFileSync(destination,path.join(reportDir,'delivered.pdf'));fs.writeFileSync(path.join(reportDir,'pdfinfo.txt'),info);fs.writeFileSync(path.join(reportDir,'extracted-text.txt'),text);
    }
    assert.equal(JSON.stringify(diagnostics).includes(destination),false);assert.equal(JSON.stringify(evaluations).includes(destination),false);
    const taskId=diagnostics.find(item=>item.event==='rust-task-start')?.taskId;assert.ok(taskId);const finalTask=await client.getTaskState(taskId);
    const report = { passed: true,frozenSha256:frozen,nativePdfFailureMode:pdfServiceUnavailable?'service_unavailable':cancelPdfDialog?'dialog_cancelled':'none',pdfDialogCancelled:cancelPdfDialog,pdfServiceUnavailable,unavailableCapabilityObservations,pdfSha256:cancelPdfDialog||pdfServiceUnavailable?null:sha(destination),pdfBytes:cancelPdfDialog||pdfServiceUnavailable?0:fs.statSync(destination).size,actualPdfParsed:!cancelPdfDialog&&!pdfServiceUnavailable,actualFilesystemReadback:!cancelPdfDialog&&!pdfServiceUnavailable,saveDialogResultFixture:!pdfServiceUnavailable,consentFixture:!pdfServiceUnavailable,actualOsPicker:false,acceptance:'not-attested',approvalRequests,initialPendingChecks,finalRustTaskStatus:finalTask?.status??null,taskAbsentAfterOwnerRelease:finalTask===null, productionChatRuntime: true, actualBrowserManagerIsolatedCdp: true, actualElectronNativeServices: true, actualRustAuthority: true,
      provider: realOpenAI ? 'openai' : 'ollama-fixture', model: realOpenAI ? 'gpt-5-mini' : 'native-chat-fixture', processing: realOpenAI ? 'remote' : 'local-fixture',
      realProviderInference: realOpenAI, providerTransport: providerCalls, fixtureProviderCalls, fixturePlanner: !realOpenAI, fixtureAssessor: true,
      fixtureTabRegistry: false, actualTabsLifecycle:true, renderedUiVerified: false, realModelQualityAttested: false,
      platform: process.platform, arch: process.arch, results, modelCalls, maxPromptBytes, manualBlocks, genericExecutions, clipboardWrites, fileExports, dialogs, pins, unpins };
    fs.writeFileSync(path.join(reportDir,'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({passed:report.passed,pdfBytes:report.pdfBytes,approvals:approvalRequests}));
  } catch (error) { fs.writeFileSync(path.join(reportDir,'failure.json'),JSON.stringify({error:String(error.stack||error),modelCalls,dialogs,fileExports,approvalRequests,debug},null,2)+'\n');console.error('Native chat smoke failed:', error); process.exitCode = 1; }
  finally {
    if (manager) await manager.disconnect(); if (client) await client.stop(1500);
    clipboard.writeText = originalClipboardWrite; dialog.showSaveDialog = originalSaveDialog; pageToolsDispatcher.setAgentStatus(false, 'USER');
    sharedPermissionManager.setRequestHandler(undefined);registerChatRuntime({ getExtensions: () => null, appendSessionLog: () => {} }); resetBrowserTabsForTests(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (view && !view.webContents.isDestroyed()) view.webContents.close(); if (owner && !owner.isDestroyed()) owner.destroy();
    if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})().catch(error => { console.error('Native chat smoke failed:', error); app.exit(1); });
