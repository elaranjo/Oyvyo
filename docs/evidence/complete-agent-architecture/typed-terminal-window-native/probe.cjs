/* Actual chat/runtime/CDP/Rust/physical coordinators. Planner, evaluators, approval and
 * finalizer are fixtures; the default production chat has no finalizer and remains gated. */
require('ts-node/register/transpile-only');
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
app.on('window-all-closed',()=>{});
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-terminal-runtime-'));app.setPath('userData',temp);
const tabs=require('../../dist/main/tabs');
const {attachNormalWindowCloseCoordinator}=require('../../dist/main/window_close_coordinator');
const {PrivateWindowCoordinator}=require('../../dist/security/private_window/private_window_coordinator');
const {windowContextRegistry}=require('../../dist/profiles/window_context_registry');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {BrowserManager}=require('../../dist/core/browser_manager');
const {VisualPerceptionLayer}=require('../../dist/ai/visual_perception');
const {PageUnderstandingService}=require('../../dist/ai/page_understanding_service');
const {pageToolsDispatcher}=require('../../dist/tools/page_tools_dispatcher');
const {sharedPermissionManager}=require('../../dist/agents/agent_permissions');
const runtime=require('../../dist/core/browser_task_runtime'),actualRuntime=runtime.runBrowserTask;
let finalizeFixture;
runtime.runBrowserTask=options=>{assert.equal(options.onTerminalWindowReconciled,undefined);return actualRuntime({...options,onTerminalWindowReconciled:finalizeFixture});};
const {handleChatInput,registerChatRuntime,abortCurrentChat}=require('../../dist/main/chat');
const {settingsCache}=require('../../dist/main/settings');
let server,client,owner,manager,extensions,currentTabId,variant,secret,lastTaskId,windowId;const owners=[];
let plannerCalls=0,localAssessments=0,externalAssessments=0,afterPageReads=0,afterPageReports=0,terminalStarted=false;
const verdict=prompt=>{
 if(prompt.includes('TERMINAL EFFECT ASSESSMENT'))return{effect:variant==='uncertain'?'uncertain':'confirmed',impact:variant==='uncertain'?'uncertain':'nonblocking',uncertainty:variant==='uncertain'?'causal_attribution':null};
 return{status:variant==='pending'?'pending':variant==='uncertain'?'uncertain':'complete',next_requirement:variant==='pending'?{kind:'action',missing_delivery:'Requested summary has not been delivered',next_step:'Produce the requested summary from a fresh permitted context'}:null};
};
process.on('uncaughtException',error=>{console.error(error);app.exit(1);});
(async()=>{try{
 await app.whenReady();
 server=http.createServer((request,response)=>{
  response.setHeader('content-type',request.url==='/api/chat'?'application/json':'text/html');
  if(request.url!=='/api/chat'){response.end(`<title>Public terminal source</title><p>Public source for requested summary.</p><p>${secret||''}</p>`);return;}
  let body='';request.on('data',chunk=>{body+=chunk;});request.on('end',()=>{
   try{const input=JSON.parse(body),prompt=input.messages.at(-1).content;assert.ok(!prompt.includes(secret));
    let output;
    if(prompt.includes('TERMINAL EFFECT ASSESSMENT')||prompt.includes('TERMINAL GOAL ASSESSMENT')){externalAssessments++;output=variant==='malformed'?'{malformed':JSON.stringify(verdict(prompt));}
    else{assert.ok(prompt.includes('resource_id=tabs supports native_state/tab_absent'));plannerCalls++;const action={action_type:'native_tool',target_id:null,x:null,y:null,value:JSON.stringify({tool:'tab_close',tab_id:currentTabId}),thought:'The original browser window and its sole tab are closed',effect_dependency:'independent'};const expectation={schema_version:1,subject:{kind:'native_resource',resource_id:'tabs'},predicate:{kind:'native_state',state:{kind:'tab_absent',tab_id:currentTabId}}};output=JSON.stringify({action,expectation});}
    response.end(JSON.stringify({message:{content:output},done:true}));
   }catch(error){console.error('Fixture provider rejected:',error.message);response.statusCode=500;response.end('{}');}
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const endpoint=`http://127.0.0.1:${server.address().port}`;
 client=new RustSidecarClient({executablePath:path.resolve(process.env.OYVYO_SIDECAR_PATH),env:{...process.env,OYVYO_USER_DATA_DIR:temp}});assert.equal((await client.start()).state,'ready');assert.ok(client.status.capabilities.includes('agent.typed-effect-expectation.v1'));
 const start=client.startTask.bind(client);client.startTask=async(...args)=>{lastTaskId=args[0];return start(...args);};
 const record=client.recordTerminalWindowClose.bind(client);client.recordTerminalWindowClose=async(...args)=>{if(args[1].state.kind==='window_close_prepared')terminalStarted=true;return record(...args);};
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>owners.find(w=>`window-${w.id}`===id),isBusy:()=>!!extensions?.isBusy,getBrowserManager:()=>manager,getBrowserSession:partition=>session.fromPartition(partition)});
 const observe=client.observeTask.bind(client);client.observeTask=async(...args)=>{if(terminalStarted&&owner.isDestroyed())afterPageReports++;return observe(...args);};
 const results=[];
 for(variant of ['normal','private','pending','malformed','uncertain','external','declined','cancel-during-effect']){
  secret=`TERMINAL_RUNTIME_PRIVATE_${variant}_7654321`;terminalStarted=false;afterPageReads=0;afterPageReports=0;
  const counts={planner:plannerCalls,local:localAssessments,external:externalAssessments};const privateMode=variant==='private',finalized=[],diagnostics=[],outgoing=[];
  const profile={id:`runtime-${variant}`,partition:`persist:profile-runtime-${variant}`,status:'active'};
  if(privateMode){const coordinator=new PrivateWindowCoordinator();profile.partition=coordinator.getOrCreatePrivatePartition(profile.id);coordinator.setSessionRegistry(partition=>session.fromPartition(partition,{cache:false}));coordinator.setTaskWindowCloseHandler(tabs.claimTaskWindowCloseCoordinator);coordinator.setPrivateTabsCleanupHandler(async(p,partition,id,task)=>{for(const tab of tabs.getTabsForContext(p,partition,id))if(!(task?await task.closeTab(tab.id):await tabs.closeTabAndWait(tab.id,{applyLastTabPolicy:false})))return false;return true;});owner=coordinator.createPrivateWindow(undefined,profile.id);owner.hide();}
  else owner=new BrowserWindow({show:false,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});
  owners.push(owner);const originalOwner=owner;windowId=`window-${owner.id}`;windowContextRegistry.bindWindow(owner,profile);assert.ok(windowContextRegistry.activateWindow(owner,profile));tabs.getTabDomainWindowId();
  currentTabId=`runtime-source-${variant}`;assert.equal(tabs.createTab(endpoint,profile,{id:currentTabId,targetWindowId:windowId,activation:'foreground'}),currentTabId);
  const sourceTab=tabs.getBrowserTabs().get(currentTabId);const contents=sourceTab.view.webContents;if(contents.isLoading())await new Promise(resolve=>contents.once('did-stop-loading',resolve));
  if(!privateMode)attachNormalWindowCloseCoordinator(owner,{capture:()=>({tabIds:[currentTabId],persist:async()=>{assert.ok(contents.isDestroyed());}}),onRefused:async()=>{},onError:error=>{throw error;}});
  tabs.setTabPreferences({lastTabPolicy:'close-window'},profile.id);
  const coldScope={task_id:'default-unavailable',profile_id:profile.id,window_id:windowId,tab_id:currentTabId,objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
  assert.ok(!pageToolsDispatcher.prepareTaskToolContext(coldScope,true,true,true,true).scopedTabs.includes(currentTabId));
  manager=new BrowserManager();manager.setActiveTabProvider(id=>{const tab=tabs.getBrowserTabs().get(id??currentTabId);return tab?{tabId:tab.id,webContents:tab.view.webContents}:undefined;});
  const evaluate=manager.evaluateAgent.bind(manager);manager.evaluateAgent=async(...args)=>{if(terminalStarted&&contents.isDestroyed()&&args[0]===runtime.TASK_OBSERVATION)afterPageReads++;return evaluate(...args);};
  const perception=new VisualPerceptionLayer(manager),pageUnderstanding=new PageUnderstandingService(manager);
  const reasoning={pinActiveTask:()=>{},unpinActiveTask:()=>{},ensureReady:async()=>true,setChatOpen:()=>{},listModels:async()=>[],generate:async()=>({response:''}),chat:async({messages})=>{
   const prompt=messages.at(-1).content;assert.ok(!prompt.includes(secret));
   if(prompt.startsWith("Classify whether the user's latest message"))return{response:JSON.stringify({objective_changed:false,objective:null,confidence:1})};
   if(prompt.includes('TASK COMPLETION ASSESSMENT')&&!prompt.includes('TERMINAL EFFECT ASSESSMENT'))return{response:JSON.stringify({answer:null,status:'pending',completed:false,quote:null,confidence:1,evidence:['page_after'],explanation:'Controlled operation is pending.',next_requirement:{kind:'action',missing_delivery:'Close the source window',next_step:'Use the authorized native tool and verify its readback'}})};
   assert.ok(prompt.includes('typed_expected_predicate')&&prompt.includes('tab_absent'));
   assert.ok(prompt.includes('TERMINAL EFFECT ASSESSMENT')||prompt.includes('TERMINAL GOAL ASSESSMENT'));
   assert.ok(contents.isDestroyed());localAssessments++;
   if(variant==='cancel-during-effect'){assert.equal(abortCurrentChat(windowId),true);return{response:JSON.stringify(verdict(prompt))};}
   if(variant==='external')throw new Error('Controlled local assessor unavailable');
   return{response:variant==='malformed'?'{malformed':JSON.stringify(verdict(prompt))};
  }};
  extensions={isBusy:false,embeddedModels:reasoning,browserManager:manager,pageUnderstanding,actionAgent:{visualPerception:perception,execute:async()=>{throw new Error('Terminal native action reached generic executor');},scheduleCursorDismissal:async()=>{}}};
  const send=owner.webContents.send.bind(owner.webContents);owner.webContents.send=(...args)=>{outgoing.push(args);return send(...args);};
  settingsCache.provider='ollama';settingsCache.ollamaUrl=endpoint;settingsCache.models.controller='fixture-terminal';settingsCache.models.action='fixture-terminal';
  registerChatRuntime({getExtensions:()=>extensions,getSidecar:()=>client,terminalJournal:{prepare:()=>{},forgetPrivateRecord:()=>{}},appendSessionLog:item=>diagnostics.push(item)});
  sharedPermissionManager.setRequestHandler(request=>{assert.equal(tabs.closeTab(currentTabId),false);assert.equal(tabs.closeTab(currentTabId,{taskPermit:{},includePinned:true,confirmSensitive:true}),false);sharedPermissionManager.resolve(request.id,variant!=='declined');});
  finalizeFixture=async receipt=>{assert.ok(!JSON.stringify(receipt).includes(secret));assert.equal(receipt.scope.task_id,lastTaskId);finalized.push(structuredClone(receipt));};
  const result=await handleChatInput(`${variant==='pending'?'Close this last window and provide a summary':'Close this last window'}; senha="${secret}"`,currentTabId);
  const state=await client.getTaskState(lastTaskId);const expected=variant==='declined'?'Failed':variant==='cancel-during-effect'?'Cancelled':['pending','malformed','uncertain'].includes(variant)?'Suspended':'Completed';
  if(state.status!==expected)console.error('Unexpected terminal state:',variant,state.status,result,diagnostics.slice(-5));
  assert.equal(state.status,expected);assert.equal(originalOwner.isDestroyed(),variant!=='declined');
  assert.equal(finalized.length,['declined','cancel-during-effect'].includes(variant)?0:1);
  assert.equal(afterPageReads,0);assert.equal(afterPageReports,0);assert.equal(extensions.isBusy,false);assert.equal(pageToolsDispatcher.isAgentControlActive(),false);
  assert.ok(!JSON.stringify([diagnostics,outgoing,finalized]).includes(secret));
  const planStatus=sourceTab.messages.at(-1)?.plan?.[0]?.status??null;
  if(finalized.length){assert.equal(finalized[0].goal,variant==='pending'?'pending':['malformed','uncertain'].includes(variant)?'uncertain':'complete');assert.equal(planStatus,['malformed','uncertain'].includes(variant)?'in_progress':'completed');}
  results.push({variant,taskStatus:state.status,planStatus,goal:finalized[0]?.goal??null,windowDestroyed:originalOwner.isDestroyed(),sourceDestroyed:contents.isDestroyed(),plannerCalls:plannerCalls-counts.planner,localAssessments:localAssessments-counts.local,externalAssessments:externalAssessments-counts.external,finalizedReceipts:finalized.length,afterPageReads,afterPageReports,busyReleased:true});
  await client.cancelTask(lastTaskId);await manager.disconnect();extensions.isBusy=false;for(const tab of [...tabs.getBrowserTabs().values()].filter(tab=>tab.windowId===windowId))await tabs.closeTabAndWait(tab.id,{applyLastTabPolicy:false});if(!originalOwner.isDestroyed())originalOwner.destroy();
 }
 const report={passed:true,productionChatAndRuntime:true,actualManagerCdp:true,actualRustAndPhysicalCoordinators:true,typedFixtureGate:true,fixturePlanner:true,fixtureAssessors:true,fixtureApproval:true,fixtureFinalizer:true,fixtureJournalPreparation:true,defaultChatDiscoveryStillWithheld:true,manualBusyAndForgedPermitBlocked:true,noAfterPageRead:true,appShutdownNotExercised:true,durableReceiptNotExercised:true,continuationNotExercised:true,renderedUiVerified:false,realModelQualityAttested:false,results,platform:process.platform,arch:process.arch,acceptance:'not-attested'};
 if(process.env.OYVYO_TERMINAL_RUNTIME_REPORT)fs.writeFileSync(process.env.OYVYO_TERMINAL_RUNTIME_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){console.error('Terminal runtime smoke failed:',error);process.exitCode=1;}
finally{extensions&&(extensions.isBusy=false);sharedPermissionManager.setRequestHandler(null);registerChatRuntime({getExtensions:()=>null,appendSessionLog:()=>{}});if(manager)await manager.disconnect();if(client)await client.stop(1500);for(const tab of tabs.getBrowserTabs().values())if(!tab.view.webContents.isDestroyed())tab.view.webContents.close({waitForBeforeUnload:false});tabs.getBrowserTabs().clear();tabs.registerTabsRuntime({getMainWindow:()=>null,isBusy:()=>false});for(const win of owners)if(!win.isDestroyed())win.destroy();if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{recursive:true,force:true});app.exit(process.exitCode||0);}
})().catch(error=>{console.error(error);app.exit(1);});
