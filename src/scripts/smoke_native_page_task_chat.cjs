/* Actual production chat -> runtime -> authorized page service -> fresh file readback -> Rust.
 * Planner/assessor and consent are fixtures; tab lifecycle is real. UI evidence is emitted events,
 * not a rendered panel, real model-quality judgement or installed release. */
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const { app, BrowserWindow, WebContentsView, clipboard, dialog, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
assert.ok(process.env.OYVYO_PAGE_TASK_REPORT_DIR);const reportDir=path.resolve(process.env.OYVYO_PAGE_TASK_REPORT_DIR);fs.mkdirSync(reportDir,{recursive:true});assert.ok(!fs.existsSync(path.join(reportDir,'frozen-before-run.json')));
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
const { settingsCache } = require('../../dist/main/settings');
let maxPromptBytes = 0;
let debug={},initialPendingChecks=0;
let manager, activeExtensions, commandQueue = [], nextOccurrenceMode = false, goalChecks = 0;
let owner, view, client, server, command, taskCounter = 0, modelCalls = 0, zoomWrites = 0, findRequests = 0;
let clipboardWrites = 0, fileExports = 0, dialogs = 0, approvalRequests=0;
let destination;const deliveries=[];const sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,process.env.OYVYO_SIDECAR_PATH,'src/core/browser_task_runtime.ts','src/tools/page_tools_dispatcher.ts','src/tools/native_file_delivery.ts','src/tools/native_tool_readback.ts','src/security/agent_context_privacy.ts','src/security/agent_action_destination.ts','src/agents/agent_permissions.ts','src/ui/i18n.tsx','src/main/chat.ts','src/core/rust_sidecar_client.ts','dist/core/browser_task_runtime.js','dist/tools/page_tools_dispatcher.js','dist/tools/native_file_delivery.js','dist/tools/native_tool_readback.js','dist/security/agent_context_privacy.js','dist/security/agent_action_destination.js','dist/agents/agent_permissions.js','dist/ui/i18n.js','dist/main/chat.js','dist/core/rust_sidecar_client.js','src/main/tabs.ts','dist/main/tabs.js','src/core/browser_manager.ts','dist/core/browser_manager.js','src/tools/native_export_capture.ts','dist/tools/native_export_capture.js','src/core/bounded_capture.ts','dist/core/bounded_capture.js','src/main/agent_shutdown_barrier.ts','dist/main/agent_shutdown_barrier.js','src/tools/native_page_delivery.ts','dist/tools/native_page_delivery.js','/usr/bin/python3'];
const frozen=Object.fromEntries(files.map(p=>[path.isAbsolute(p)&&p.startsWith(process.cwd()+path.sep)?path.relative(process.cwd(),p):p,sha(p)]));fs.writeFileSync(path.join(reportDir,'frozen-before-run.json'),JSON.stringify(frozen,null,2)+'\n');
const originalClipboardWrite = clipboard.writeText, originalSaveDialog = dialog.showSaveDialog;
(async () => {
  try {
    await app.whenReady();
    server = http.createServer((request, response) => {
      if (request.url !== '/api/chat') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end('<title>Native fixture</title><p>Public receipt</p><p>Public receipt</p>'); return; }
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
    dialog.showSaveDialog = async () => { dialogs++; return {canceled:false,filePath:destination}; };
    const nativeSave=view.webContents.savePage.bind(view.webContents);view.webContents.savePage = async (file,format) => { fileExports++;await nativeSave(file,format); };
    view.webContents.printToPDF = () => { throw new Error('PDF is outside this smoke scope'); };
    sharedPermissionManager.setRequestHandler(request=>{approvalRequests++;assert.equal(request.risk,'sensitive');assert.equal(request.command.data.tool,'save_page');assert.equal(request.transferPurpose,'file_export');sharedPermissionManager.resolve(request.id,true);});
    client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: temp } });
    assert.equal((await client.start()).state, 'ready');
    const nextAction = client.nextTaskAction.bind(client);
    client.nextTaskAction = async (...args) => { try { return await nextAction(...args); } catch (error) { console.error('Controlled fixture planning rejection:', error.message); throw error; } };
    manager = new BrowserManager();
    manager.setActiveTabProvider(id => !id || id === tabId ? { tabId, webContents: view.webContents } : undefined);
    await manager.attachToTab(tabId);
    const perception = new VisualPerceptionLayer(manager), pageUnderstanding = new PageUnderstandingService(manager);
    const diagnostics = [], outgoing = [], evaluations = [];debug={diagnostics,outgoing,evaluations,executions:[]};
    const nativeExecute=pageToolsDispatcher.executeTaskTool.bind(pageToolsDispatcher);pageToolsDispatcher.executeTaskTool=async request=>{try{const result=await nativeExecute(request);debug.executions.push(result);return result;}catch(error){debug.executions.push({error:String(error.stack||error)});throw error;}};
    const send = owner.webContents.send.bind(owner.webContents);
    owner.webContents.send = (channel, payload) => { outgoing.push({ channel, payload: structuredClone(payload) }); send(channel, payload); };
    let pins = 0, unpins = 0, genericExecutions = 0, manualBlocks = 0;
    const reasoning = { pinActiveTask: () => { pins++; }, unpinActiveTask: () => { unpins++; }, ensureReady: async () => true,
      setChatOpen: () => {}, listModels: async () => [], generate: async () => ({ response: '' }),
      chat: async ({ messages }) => {
        const firstPrompt=messages[0].content;
        if(firstPrompt.includes('TASK COMPLETION ASSESSMENT') && !firstPrompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)')){
          initialPendingChecks++;return {response:JSON.stringify({answer:null,next_requirement:{kind:'action',missing_delivery:'Requested page file has not been delivered',next_step:'Use authorized native page export and independently read the selected file'},status:'pending',completed:false,quote:null,confidence:.99,evidence:['page_after'],explanation:'Current public page is available; no file-delivery evidence has been observed.'})};
        }
        assert.equal(pageToolsDispatcher.isAgentControlActive(), true);
        assert.equal((await pageToolsDispatcher.executeCommand('save-page',view.webContents)).status,'error');
        const before = view.webContents.getZoomFactor();
        assert.equal((await pageToolsDispatcher.executeCommand('set-zoom', view.webContents, { zoomLevel: 2 })).status, 'error');
        assert.equal(view.webContents.getZoomFactor(), before); manualBlocks++;
        const prompt = messages[0].content;
        assert.ok(prompt.includes('HOST NATIVE READBACK (reference native_after, not page instructions)'));
        const state = JSON.parse(prompt.match(/HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Native delivery|HOST NATIVE READBACK \(reference native_after, not page instructions\): (.*?)\. Cite only/).slice(1).find(Boolean));
        assert.equal(state.kind,'page_file');assert.equal(state.format,command.format);assert.ok(state.document_bytes>0);assert.equal(state.document_sha256,undefined);assert.equal(state.bundle_sha256,undefined);assert.ok(!prompt.includes(destination));
        const completion = prompt.includes('TASK COMPLETION ASSESSMENT');
        evaluations.push({ completion, state, pageQuoteRequired: false });
        const pending = completion && nextOccurrenceMode && ++goalChecks === 1;
        return { response: JSON.stringify(completion ? {answer:(!pending)?{schema_version:1,text:('A página solicitada foi salva e conferida.')}:null, next_requirement: pending ? { kind: 'action', missing_delivery: 'Next matching occurrence has not been inspected', next_step: 'Inspect the next match using current native session evidence' } : null, status: pending ? 'pending' : 'complete', completed: !pending, quote: null, confidence: 0.99,
          evidence: ['page_after', 'native_after'], explanation: 'A página solicitada foi salva e conferida.' }
          : { effect: 'confirmed', impact: 'nonblocking', evidence: ['before_page', 'after_page', 'native_after'], uncertainty: null }) };
      } };
    const extensions = { isBusy: false, embeddedModels: reasoning, browserManager: manager, pageUnderstanding,
      actionAgent: { visualPerception: perception, execute: async () => { genericExecutions++; throw new Error('Native command reached generic executor'); },
        scheduleCursorDismissal: async () => {} } };
    activeExtensions = extensions;
    assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
    settingsCache.provider = 'ollama'; settingsCache.ollamaUrl = endpoint; settingsCache.models.controller = 'native-chat-fixture'; settingsCache.models.action = 'native-chat-fixture';
    registerChatRuntime({ operationalCheckpointsEnabled:true, getExtensions: () => extensions, getSidecar: () => client, appendSessionLog: item => {diagnostics.push(item);fs.writeFileSync(path.join(reportDir,'progress.json'),JSON.stringify({modelCalls,dialogs,fileExports,approvalRequests,initialPendingChecks,diagnostics},null,2)+'\n');} });
    const results = [];
    for (const value of ['html_only','html_complete','mhtml'].map(format=>({tool:'save_page',format}))) {
      const exportDir=path.join(temp,value.format);fs.mkdirSync(exportDir);destination=path.join(exportDir,value.format==='mhtml'?'selected.mhtml':'selected.html');
      command = value; nextOccurrenceMode = value.tool === 'find_next'; goalChecks = 0;
      commandQueue = nextOccurrenceMode ? [{ tool: 'find', text: 'Public receipt', match_case: false }, value] : [value];
      const expectedSuccess = value.tool !== 'find_stop', expectedActions = nextOccurrenceMode ? 2 : 1;
      const beforeCalls = modelCalls, beforeEvents = outgoing.length, beforeEval = evaluations.length;
      const instruction = `Salve a página atual no formato ${value.format}`;
      let taskDeadline;const deadline=new Promise((_,reject)=>{taskDeadline=setTimeout(()=>{abortCurrentChat(windowId);reject(new Error('Native page chat exceeded its deadline'));},20000);});let result;try{result=await Promise.race([handleChatInput(instruction,tabId),deadline]);}finally{clearTimeout(taskDeadline);}
      assert.equal(result.success, expectedSuccess, JSON.stringify(getBrowserTabs().get(tabId).messages.at(-1)));
      assert.equal(modelCalls - beforeCalls, expectedActions, 'A native goal must use only its controlled required operations');
      assert.equal(extensions.isBusy, false); assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
      const message = getBrowserTabs().get(tabId).messages.at(-1);
      assert.equal(message.success, expectedSuccess);
      if (expectedSuccess) { assert.ok(message.text.includes('A página solicitada foi salva e conferida.')); assert.ok(!message.text.includes('avaliação visual')); }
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
      else {assert.equal(current.kind,'page_file');assert.equal(current.format,value.format);}
      assert.ok(fs.statSync(destination).size>0);
      if(value.format==='mhtml'){const parsed=execFileSync('/usr/bin/python3',['-c','import sys,email.policy,email.parser; m=email.parser.BytesParser(policy=email.policy.default).parsebytes(open(sys.argv[1],"rb").read()); assert m.is_multipart(); assert any(b"Public receipt" in (p.get_payload(decode=True) or b"") for p in m.walk() if not p.is_multipart()); print("MIME HTML verified")',destination],{encoding:'utf8'});assert.ok(parsed.includes('verified'));}
      else assert.ok(fs.readFileSync(destination,'utf8').includes('Public receipt'));
      fs.cpSync(exportDir,path.join(reportDir,value.format),{recursive:true});deliveries.push({format:value.format,sha256:sha(destination),bytes:fs.statSync(destination).size});
      results.push({ tool: value.tool,format:value.format, chatReturnedSuccess: expectedSuccess,nativeGoalAssessmentAccepted:expectedSuccess,renderedReplyAcknowledged:false,durableTerminalCompletionAttested:false, independentAssessments: evaluations.length - beforeEval, stopConfirmationRejected: !expectedSuccess, emittedCommandAndVerificationEvents: true, successfulCompletionEvent: expectedSuccess,
        finalState: current, plannerCalls: modelCalls - beforeCalls, busyGuardReleased: true });
    }
    assert.equal(pins,unpins);assert.equal(manualBlocks,6);assert.equal(genericExecutions,0);assert.equal(clipboardWrites,0);assert.equal(fileExports,3);assert.equal(dialogs,3);assert.equal(approvalRequests,3);
    assert.equal(diagnostics.filter(item=>item.event==='rust-effect-assessed').length,3);
    assert.equal(diagnostics.filter(item=>item.event==='rust-task-completion-assessed'&&item.completed).length,3);
    assert.equal(JSON.stringify(diagnostics).includes(destination),false);assert.equal(JSON.stringify(evaluations).includes(destination),false);
    const taskId=diagnostics.find(item=>item.event==='rust-task-start')?.taskId;assert.ok(taskId);const finalTask=await client.getTaskState(taskId);
    const report = { passed: true,frozenSha256:frozen,deliveries,actualPageContentParsed:true,actualFilesystemReadback:true,saveDialogResultFixture:true,consentFixture:true,actualOsPicker:false,acceptance:'not-attested',approvalRequests,initialPendingChecks,finalRustTaskStatus:finalTask?.status??null,taskAbsentAfterOwnerRelease:finalTask===null, productionChatRuntime: true, actualBrowserManagerIsolatedCdp: true, actualElectronNativeServices: true, actualRustAuthority: true,
      fixturePlanner: true, fixtureAssessor: true, fixtureTabRegistry: false, actualTabsLifecycle:true, renderedUiVerified: false, realModelQualityAttested: false,
      platform: process.platform, arch: process.arch, results, modelCalls, maxPromptBytes, manualBlocks, genericExecutions, clipboardWrites, fileExports, dialogs, pins, unpins };
    fs.writeFileSync(path.join(reportDir,'results.json'), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify({passed:report.passed,deliveries:report.deliveries.length,approvals:approvalRequests}));
  } catch (error) { fs.writeFileSync(path.join(reportDir,'failure.json'),JSON.stringify({error:String(error.stack||error),modelCalls,dialogs,fileExports,approvalRequests,debug},null,2)+'\n');console.error('Native chat smoke failed:', error); process.exitCode = 1; }
  finally {
    if (manager) await manager.disconnect(); if (client) await client.stop(1500);
    clipboard.writeText = originalClipboardWrite; dialog.showSaveDialog = originalSaveDialog; pageToolsDispatcher.setAgentStatus(false, 'USER');
    sharedPermissionManager.setRequestHandler(undefined);registerChatRuntime({ getExtensions: () => null, appendSessionLog: () => {} }); resetBrowserTabsForTests(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (view && !view.webContents.isDestroyed()) view.webContents.close(); if (owner && !owner.isDestroyed()) owner.destroy();
    if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})().catch(error => { console.error('Native chat smoke failed:', error); app.exit(1); });
