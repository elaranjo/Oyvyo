/* Actual production chat -> runtime -> scoped native service -> readback -> Rust.
 * Planner/assessor and tab registry are fixtures. UI evidence is emitted events,
 * not a rendered panel, real model-quality judgement or installed release. */
require('ts-node/register/transpile-only');
const { app, BrowserWindow, clipboard, dialog, session } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const { appendSanitizedDiagnostic } = require('../../dist/security/agent_diagnostics');
const traceFile=process.env.OYVYO_NATIVE_CHAT_TRACE; if(traceFile)assert.ok(!fs.existsSync(traceFile),'Fresh diagnostic fixture output required');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'oyvyo-native-chat-')); app.setPath('userData', temp);
const { pageToolsDispatcher } = require('../../dist/tools/page_tools_dispatcher');
const { getBrowserTabs, registerTabsRuntime } = require('../../dist/main/tabs');
const { windowContextRegistry } = require('../../dist/profiles/window_context_registry');
const { RustSidecarClient } = require('../../dist/core/rust_sidecar_client');
const { BrowserManager } = require('../../dist/core/browser_manager');
const { VisualPerceptionLayer } = require('../../dist/ai/visual_perception');
const { PageUnderstandingService } = require('../../dist/ai/page_understanding_service');
const { handleChatInput, registerChatRuntime, abortCurrentChat } = require('../../dist/main/chat');
const { settingsCache } = require('../../dist/main/settings');
const { AgentPrivateInputs } = require('../../dist/security/agent_private_input');
const secretSeed = 'CONTROLLED_ZOOM_PRIVATE_SENTINEL_9473';
let maxPromptBytes = 0, deadline, initialPendingChecks=0;
let manager, activeExtensions, commandQueue = [], nextOccurrenceMode = false, goalChecks = 0;
let owner, view, client, server, command, taskCounter = 0, modelCalls = 0, zoomWrites = 0, findRequests = 0;
let clipboardWrites = 0, fileExports = 0, dialogs = 0, baselines = [], protectedSnapshots = [];
const originalClipboardWrite = clipboard.writeText, originalSaveDialog = dialog.showSaveDialog;
(async () => {
  try {
    await app.whenReady();deadline=setTimeout(()=>{ if(windowId) abortCurrentChat(windowId); },15000);
    server = http.createServer((request, response) => {
      if (request.url !== '/api/chat') { response.setHeader('content-type', 'text/html; charset=utf-8'); response.end('<title>Native fixture</title><p>Public receipt</p><p>Public receipt</p>'); return; }
      let body = ''; request.on('data', chunk => { body += chunk; }); request.on('end', () => {
        const input = JSON.parse(body); const prompt = input.messages.at(-1).content; assert.ok(!prompt.includes(secretSeed)); assert.ok(prompt.includes('HOST NATIVE TOOL CAPABILITIES'));
        maxPromptBytes = Math.max(maxPromptBytes, Buffer.byteLength(prompt)); assert.ok(Buffer.byteLength(prompt) <= 7000); modelCalls++;
        assert.ok(prompt.includes('resource_id=zoom, factor=1'));
        const action={ action_type:'native_tool',target_id:null,x:null,y:null,value:JSON.stringify(commandQueue.shift() ?? command),thought:'Requested native zoom becomes observable',effect_dependency:'independent' };
        const expectation={schema_version:1,subject:{kind:'native_resource',resource_id:'zoom'},predicate:{kind:'native_state',state:{kind:'zoom_equals',factor:1.25}}};
        response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ message: { content: JSON.stringify({action,expectation}) }, done: true }));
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
    client = new RustSidecarClient({ executablePath: path.resolve(process.env.OYVYO_SIDECAR_PATH), env: { ...process.env, OYVYO_USER_DATA_DIR: temp } });
    assert.equal((await client.start()).state, 'ready');
    const observe = client.observeTask.bind(client); client.observeTask = async (...args) => { const baseline=args[1]?.content?.native_zoom_baseline; if(args[1]?.protectedData) protectedSnapshots.push({hasBaseline:Boolean(baseline),leaked:JSON.stringify(args[1]).includes(secretSeed)}); if(baseline) baselines.push(structuredClone(baseline)); return observe(...args); };
    const nextAction = client.nextTaskAction.bind(client);
    client.nextTaskAction = async (...args) => { try { return await nextAction(...args); } catch (error) { console.error('Controlled fixture planning rejection:', error.message); throw error; } };
    manager = new BrowserManager();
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
        const assessmentPrompt=messages.map(message=>String(message.content)).join('\n'); assert.ok(!assessmentPrompt.includes(secretSeed));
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
    const extensions = { isBusy: false, embeddedModels: reasoning, browserManager: manager, pageUnderstanding,
      actionAgent: { visualPerception: perception, execute: async () => { genericExecutions++; throw new Error('Native command reached generic executor'); },
        scheduleCursorDismissal: async () => {} } };
    activeExtensions = extensions;
    assert.equal(pageToolsDispatcher.isAgentControlActive(), false);
    settingsCache.provider = 'ollama'; settingsCache.ollamaUrl = endpoint; settingsCache.models.controller = 'native-chat-fixture'; settingsCache.models.action = 'native-chat-fixture';
    registerChatRuntime({ getExtensions: () => extensions, getSidecar: () => client, appendSessionLog: item => { diagnostics.push(item);if(traceFile)appendSanitizedDiagnostic(traceFile,item); } });
    const mode=process.env.OYVYO_ZOOM_STALE_MODE;assert.ok(['stable','planning','boundary'].includes(mode));
    let changed=false,admitted=false,discarded=0,guardReadsAfterChange=0,boundaryGuardReads=0;
    const nextOriginal=client.nextTaskAction.bind(client);
    client.nextTaskAction=async(...args)=>{const value=await nextOriginal(...args);if(mode==='planning'&&!changed){actualZoom(1.5);changed=true;}return value;};
    const admitOriginal=client.beginNativeToolAction.bind(client);
    client.beginNativeToolAction=async(...args)=>{const value=await admitOriginal(...args);admitted=true;return value;};
    const discardOriginal=client.discardTaskAction.bind(client);
    client.discardTaskAction=async(...args)=>{const value=await discardOriginal(...args);discarded++;if(mode!=='stable')abortCurrentChat(windowId);return value;};
    const readOriginal=pageToolsDispatcher.readTaskZoomBaseline.bind(pageToolsDispatcher);
    pageToolsDispatcher.readTaskZoomBaseline=(...args)=>{const value=readOriginal(...args);if(mode==='boundary'&&admitted&&!changed){changed=true;queueMicrotask(()=>actualZoom(1.5));}else if(mode==='boundary'&&changed&&value?.factor===1.5){guardReadsAfterChange++;if(new Error().stack?.includes('PageToolsDispatcher.executeTaskTool'))boundaryGuardReads++;}return value;};
    const donor = new AgentPrivateInputs({ profileId: profile.id, tabId, url: endpoint }); donor.bindTask('donor'); donor.watchDestruction(view.webContents, () => {});
    const privateRef = donor.prepare(`senha="${secretSeed}"`).instruction.match(/\[private-input:v1:[a-f0-9]{32}\]/)[0];
    donor.resolveCommand({ actionId: 'donor', actionType: 'type', targetId: 1, value: privateRef }, { type: 'replaceText', data: { id: 1, text: privateRef } },
      { profileId: profile.id, tabId, taskId: 'donor', url: endpoint, fieldOrigin: endpoint, destinationOrigin: endpoint, approved: true }); donor.clear();
    command={tool:'zoom_set',factor:1.25};commandQueue=[command];
    const result=await handleChatInput('Set zoom on this page to 125 percent',tabId);
    assert.equal(clipboardWrites,0);assert.equal(fileExports,0);assert.equal(dialogs,0);assert.equal(genericExecutions,0);
    assert.ok(baselines.some(b=>b.factor===1&&b.default_factor===1)); assert.ok(protectedSnapshots.some(item=>item.hasBaseline)); assert.ok(protectedSnapshots.every(item=>!item.leaked));
    if(mode==='stable'){assert.equal(result.success,true);assert.equal(zoomWrites,1);assert.equal(view.webContents.getZoomFactor(),1.25);}
    else {assert.equal(result.success,false);assert.equal(zoomWrites,0);assert.equal(view.webContents.getZoomFactor(),1.5);assert.ok(discarded>=1);if(mode==='boundary'){assert.ok(admitted);assert.ok(guardReadsAfterChange>=1);assert.ok(boundaryGuardReads>=1);}}
    const report={passed:true,mode,actualProductionChatRuntime:true,actualElectronNativeService:true,fixturePlanner:true,fixtureAssessor:true,fixtureTabRegistry:true,protectedSnapshotCount:protectedSnapshots.length,protectedSnapshotsWithBaseline:protectedSnapshots.filter(item=>item.hasBaseline).length,realModel:false,releaseAccepted:false,baselines,modelCalls,zoomWrites,clipboardWrites,fileExports,dialogs,changed,admitted,discarded,guardReadsAfterChange,boundaryGuardReads,finalFactor:view.webContents.getZoomFactor()};
    if(process.env.OYVYO_NATIVE_CHAT_REPORT)fs.writeFileSync(process.env.OYVYO_NATIVE_CHAT_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
  } catch (error) { console.error('Native chat smoke failed:', error); process.exitCode = 1; }
  finally {
    clearTimeout(deadline);if (manager) await manager.disconnect(); if (client) await client.stop(1500);
    clipboard.writeText = originalClipboardWrite; dialog.showSaveDialog = originalSaveDialog; pageToolsDispatcher.setAgentStatus(false, 'USER');
    registerChatRuntime({ getExtensions: () => null, appendSessionLog: () => {} }); getBrowserTabs().clear(); registerTabsRuntime({ getMainWindow: () => null, isBusy: () => false });
    if (view && !view.webContents.isDestroyed()) view.webContents.close(); if (owner && !owner.isDestroyed()) owner.destroy();
    if (server) await new Promise(resolve => server.close(resolve)); fs.rmSync(temp, { recursive: true, force: true }); app.exit(process.exitCode || 0);
  }
})().catch(error => { console.error('Native chat smoke failed:', error); app.exit(1); });
