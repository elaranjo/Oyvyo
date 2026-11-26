/* Real production chat cancellation with a native macOS PDF picker.
 * Planner/assessor/permission decision fixtures. CUA operates the actual picker
 * after task cancellation; no late capture or file delivery is permitted. */
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const { app, BrowserWindow, WebContentsView, clipboard, dialog, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
assert.ok(process.env.OYVYO_PDF_TASK_REPORT_DIR);const reportDir=path.resolve(process.env.OYVYO_PDF_TASK_REPORT_DIR);fs.mkdirSync(reportDir,{recursive:true});assert.ok(!fs.existsSync(path.join(reportDir,'frozen-before-run.json')));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-chat-')); app.setPath('userData', temp);
const { pageToolsDispatcher } = require(process.cwd()+'/dist/tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime } = require(process.cwd()+'/dist/main/tabs');
const { windowContextRegistry } = require(process.cwd()+'/dist/profiles/window_context_registry');
const { RustSidecarClient } = require(process.cwd()+'/dist/core/rust_sidecar_client');
const { BrowserManager } = require(process.cwd()+'/dist/core/browser_manager');
const { VisualPerceptionLayer } = require(process.cwd()+'/dist/ai/visual_perception');
const { PageUnderstandingService } = require(process.cwd()+'/dist/ai/page_understanding_service');
const { handleChatInput, registerChatRuntime,abortCurrentChat } = require(process.cwd()+'/dist/main/chat');
const {sharedPermissionManager}=require(process.cwd()+'/dist/agents/agent_permissions');
const { settingsCache } = require(process.cwd()+'/dist/main/settings');
let maxPromptBytes = 0;
let debug={},initialPendingChecks=0;
let manager, activeExtensions, commandQueue = [], nextOccurrenceMode = false, goalChecks = 0;
let owner, view, client, server, command, taskCounter = 0, modelCalls = 0, zoomWrites = 0, findRequests = 0;
let clipboardWrites = 0, fileExports = 0, dialogs = 0, approvalRequests=0;
let nativeDialogClosed=false,nativeDialogShown=false,canonicalSelectionMatches=false;const destination=path.join(temp,'selected.pdf'),sha=p=>createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const files=[__filename,process.env.OYVYO_SIDECAR_PATH,'src/core/browser_task_runtime.ts','src/tools/page_tools_dispatcher.ts','src/tools/native_file_delivery.ts','src/tools/native_tool_readback.ts','src/security/agent_context_privacy.ts','src/security/agent_action_destination.ts','src/agents/agent_permissions.ts','src/ui/i18n.tsx','src/main/chat.ts','src/core/rust_sidecar_client.ts','dist/core/browser_task_runtime.js','dist/tools/page_tools_dispatcher.js','dist/tools/native_file_delivery.js','dist/tools/native_tool_readback.js','dist/security/agent_context_privacy.js','dist/security/agent_action_destination.js','dist/agents/agent_permissions.js','dist/ui/i18n.js','dist/main/chat.js','dist/core/rust_sidecar_client.js','src/main/tabs.ts','dist/main/tabs.js','src/core/browser_manager.ts','dist/core/browser_manager.js','src/tools/native_export_capture.ts','dist/tools/native_export_capture.js','src/core/bounded_capture.ts','dist/core/bounded_capture.js','src/main/agent_shutdown_barrier.ts','dist/main/agent_shutdown_barrier.js','/opt/homebrew/bin/pdfinfo','/opt/homebrew/bin/pdftotext'];
files.push(...Object.keys(JSON.parse(fs.readFileSync(path.join(__dirname,'frozen-before.json'))).compiledSha256));
const frozen=Object.fromEntries(files.map(p=>[path.isAbsolute(p)&&p.startsWith(process.cwd()+path.sep)?path.relative(process.cwd(),p):p,sha(p)]));fs.writeFileSync(path.join(reportDir,'frozen-before-run.json'),JSON.stringify(frozen,null,2)+'\n');
const originalClipboardWrite = clipboard.writeText, originalSaveDialog = dialog.showSaveDialog;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));const wait=async check=>{const until=Date.now()+300000;while(!await check()){assert(Date.now()<until,'Native dialog input deadline');await delay(25);}};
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
    owner = new BrowserWindow({ show: true, width:900,height:650,title:'Aether agent PDF cancellation verification', webPreferences: { partition: profile.partition, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    windowId=`window-${owner.id}`;await owner.loadURL('data:text/html,<title>Aether agent PDF cancellation verification</title><h1>Public native cancellation verification</h1>');owner.show();
    windowContextRegistry.bindWindow(owner,profile);assert.ok(windowContextRegistry.activateWindow(owner,profile));
    const tabs=require(process.cwd()+'/dist/main/tabs');
    registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===windowId?owner:null,getBrowserSession:p=>session.fromPartition(p),getBrowserManager:()=>manager,isBusy:()=>Boolean(activeExtensions?.isBusy)});
    tabs.createTab(endpoint,profile,{id:tabId,targetWindowId:windowId,activation:'foreground'});tabs.switchToTab(tabId);view=getBrowserTabs().get(tabId).view;
    const loadedDeadline=Date.now()+10000;while(view.webContents.isLoadingMainFrame()&&Date.now()<loadedDeadline)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(view.webContents.isLoadingMainFrame(),false);
    const actualZoom = view.webContents.setZoomFactor.bind(view.webContents), actualFind = view.webContents.findInPage.bind(view.webContents);
    view.webContents.setZoomFactor = factor => { zoomWrites++; return actualZoom(factor); };
    view.webContents.findInPage = (text, options) => { findRequests++; return actualFind(text, options); };
    clipboard.writeText = () => { clipboardWrites++; throw new Error('Clipboard is outside this smoke scope'); };
    dialog.showSaveDialog = async (...args) => { dialogs++;const pending=originalSaveDialog(args[0],{...args[1],defaultPath:destination});nativeDialogShown=true;fs.writeFileSync(path.join(reportDir,'ready-for-cua.json'),JSON.stringify({destination,phase:'native-picker-open',actualPickerRequested:true})+'\n');const result=await pending;nativeDialogClosed=true;canonicalSelectionMatches=!result.canceled&&typeof result.filePath==='string'&&path.basename(result.filePath)==='selected.pdf'&&fs.realpathSync(path.dirname(result.filePath))===fs.realpathSync(temp);fs.writeFileSync(path.join(reportDir,'picker-settled.json'),JSON.stringify({cancelled:result.canceled,literalPathMatches:result.filePath===destination,canonicalSelectionMatches,selectedBasename:path.basename(result.filePath||''),returnedToProductionService:true})+'\n');return result; };
    view.webContents.savePage = () => { fileExports++; throw new Error('Export is outside this smoke scope'); };
    const nativePrint=view.webContents.printToPDF.bind(view.webContents);view.webContents.printToPDF = options => { fileExports++; return nativePrint(options); };
    sharedPermissionManager.setRequestHandler(request=>{approvalRequests++;assert.equal(request.risk,'sensitive');assert.equal(request.command.data.tool,'save_pdf');assert.equal(request.transferPurpose,'file_export');sharedPermissionManager.resolve(request.id,true);});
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
    settingsCache.provider = 'ollama'; settingsCache.ollamaUrl = endpoint; settingsCache.models.controller = 'native-chat-fixture'; settingsCache.models.action = 'native-chat-fixture';
    registerChatRuntime({ operationalCheckpointsEnabled:true, getExtensions: () => extensions, getSidecar: () => client, appendSessionLog: item => {diagnostics.push(item);fs.writeFileSync(path.join(reportDir,'progress.json'),JSON.stringify({modelCalls,dialogs,fileExports,approvalRequests,initialPendingChecks,diagnostics},null,2)+'\n');} });
    command={tool:'save_pdf',landscape:false,print_background:true};commandQueue=[command];
    const task=handleChatInput('Salve a página atual como PDF',tabId);
    await wait(()=>nativeDialogShown);await wait(()=>fs.existsSync(path.join(reportDir,'cancel-task')));assert.equal(nativeDialogClosed,false);
    const cancelledAt=Date.now();abortCurrentChat(windowId);const result=await task;const cancellationReturnMs=Date.now()-cancelledAt;assert.equal(result.success,false);assert.equal(nativeDialogClosed,false);assert.equal(fileExports,0);assert.equal(dialogs,1);assert.equal(approvalRequests,1);assert.equal(extensions.isBusy,false);assert.equal(pageToolsDispatcher.isAgentControlActive(),false);
    let idle=false;const idleWait=pageToolsDispatcher.waitForNativeExportIdle(view.webContents).then(()=>{idle=true;});await delay(150);assert.equal(idle,false,'Native picker still owns the slot after task cancellation');
    const replacement=await pageToolsDispatcher.executeCommand('print-to-pdf',view.webContents);assert.equal(replacement.status,'error');assert.equal(dialogs,1);assert.equal(fileExports,0);assert.equal(idle,false);assert(!fs.existsSync(destination));
    const message=getBrowserTabs().get(tabId).messages.at(-1);assert.notEqual(message.success,true);assert.notEqual(message.taskOutcome,'completed');assert(!outgoing.some(e=>e.payload?.progress?.type==='complete'&&e.payload.progress.success));
    fs.writeFileSync(path.join(reportDir,'task-cancelled-ready-for-cua.json'),JSON.stringify({taskReturnedBeforePickerClosed:true,cancellationReturnMs,busyReleased:true,nativeOwnerStillPending:true,replacementBlocked:true,noCapture:true,noDestination:true,destination})+'\n');
    await wait(()=>nativeDialogClosed);await idleWait;await delay(100);assert(canonicalSelectionMatches,'CUA must choose the isolated destination');assert.equal(fileExports,0);assert.equal(dialogs,1);assert(!fs.existsSync(destination));assert.equal(pins,unpins);assert.equal(genericExecutions,0);assert.equal(clipboardWrites,0);assert.equal(evaluations.length,0);
    const taskId=diagnostics.find(e=>e.event==='rust-task-start')?.taskId;assert(taskId);const finalTask=await client.getTaskState(taskId);assert.notEqual(finalTask?.status,'Completed');
    const report={passed:true,temporaryRoot:temp,frozenSha256:frozen,actualProductionChat:true,actualChromium:true,actualRustAuthority:true,actualOsPicker:true,actualCuaSelectionAfterTaskCancellation:true,fixturePlanner:true,fixtureAssessor:true,fixturePermissionDecision:true,renderedAgentUi:false,realModel:false,packaged:false,acceptance:'not-attested',cancellationReturnMs,taskReturnedBeforePickerClosed:true,nativeOwnerStillPendingAfterCancellation:true,replacementBlocked:true,lateSelectionRejected:true,canonicalSelectionMatches,dialogs,approvalRequests,fileExports,noDestination:!fs.existsSync(destination),modelCalls,pins,unpins,independentPostActionAssessments:evaluations.length,taskAbsentAfterOwnerRelease:finalTask===null,finalNativeStatus:finalTask?.status??null,frozenInputsUnchanged:Object.entries(frozen).every(([p,h])=>sha(p)===h)};
    fs.writeFileSync(path.join(reportDir,'results.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({passed:true,fileExports,dialogs}));
  } catch (error) { fs.writeFileSync(path.join(reportDir,'failure.json'),JSON.stringify({error:String(error.stack||error),modelCalls,dialogs,fileExports,approvalRequests,debug},null,2)+'\n');console.error('Native chat smoke failed:', error); process.exitCode = 1; }
  finally {
    if (manager) await manager.disconnect(); if (client) await client.stop(1500);
    clipboard.writeText = originalClipboardWrite; dialog.showSaveDialog = originalSaveDialog; pageToolsDispatcher.setAgentStatus(false, 'USER');
    sharedPermissionManager.setRequestHandler(undefined);registerChatRuntime({ getExtensions: () => null, appendSessionLog: () => {} }); getBrowserTabs().clear(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (view && !view.webContents.isDestroyed()) view.webContents.close(); if (owner && !owner.isDestroyed()) owner.destroy();
    if (server) await new Promise(resolve => server.close(resolve)); app.exit(process.exitCode || 0);
  }
})().catch(error => { console.error('Native chat smoke failed:', error); app.exit(1); });
