/* Actual chat/runtime/CDP/Rust/coordinators, worker journal and host finalizer. Models/approval
 * and delivery sink are controlled; default production discovery stays gated pending delivery/recovery. */
require('ts-node/register/transpile-only');
const {app,BrowserWindow,session}=require('electron');
const {Worker}=require('node:worker_threads');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
app.on('window-all-closed',()=>{});
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-terminal-runtime-'));app.setPath('userData',temp);
const tabs=require('../../dist/main/tabs');
const {attachNormalWindowCloseCoordinator}=require('../../dist/main/window_close_coordinator');
const {PrivateWindowCoordinator}=require('../../dist/security/private_window/private_window_coordinator');
const {windowContextRegistry}=require('../../dist/profiles/window_context_registry');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {AsyncTerminalTaskJournal}=require('../../dist/main/async_terminal_task_journal');
const {TerminalTaskJournal,terminalJournalResultId}=require('../../dist/main/terminal_task_journal');
const {TerminalContinuationStore}=require('../../dist/main/terminal_continuation_store');
const {TerminalResultInbox}=require('../../dist/main/terminal_result_inbox');
const {BrowserManager}=require('../../dist/core/browser_manager');
const {VisualPerceptionLayer}=require('../../dist/ai/visual_perception');
const {PageUnderstandingService}=require('../../dist/ai/page_understanding_service');
const {pageToolsDispatcher}=require('../../dist/tools/page_tools_dispatcher');
const {sharedPermissionManager}=require('../../dist/agents/agent_permissions');
const runtime=require('../../dist/core/browser_task_runtime'),actualRuntime=runtime.runBrowserTask;
runtime.runBrowserTask=options=>{
 assert.equal(typeof options.onTerminalWindowReconciled,'function');const finalize=options.onTerminalWindowReconciled;
 if(variant==='forged-final-receipt')return actualRuntime({...options,onTerminalWindowReconciled:async(receipt,signal)=>{
  await assert.rejects(finalize({...receipt,scope:{...receipt.scope,tab_id:'forged-tab'}},signal));return finalize(receipt,signal);
 }});
 return actualRuntime(options);
};
const {handleChatInput,handleTerminalChatContinuation,registerChatRuntime,abortCurrentChat}=require('../../dist/main/chat');
const {settingsCache}=require('../../dist/main/settings');
let server,client,owner,manager,extensions,currentTabId,variant,secret,lastTaskId,windowId;const owners=[];
let plannerCalls=0,localAssessments=0,externalAssessments=0,afterPageReads=0,afterPageReports=0,terminalStarted=false,continuingStage=false;
const exerciseBeforeUnload=process.env.OYVYO_TERMINAL_BEFOREUNLOAD_OS==='1';
if(exerciseBeforeUnload)assert.equal(process.env.OYVYO_BROWSER_SMOKE_BEFOREUNLOAD_CHOICES??'','');
const exerciseOperationalCapture=process.env.OYVYO_AUTO_CAPTURE_FIXTURE==='1';
const exercisePublication=process.env.OYVYO_TERMINAL_RESULT_PUBLICATION==='1';
const exerciseSessionContinuation=process.env.OYVYO_TERMINAL_SESSION_CONTINUATION==='1';
const exerciseContinuation=exerciseSessionContinuation||process.env.OYVYO_TERMINAL_RUNTIME_CONTINUATION==='1';
const verdict=prompt=>{
 if(prompt.includes('TERMINAL EFFECT ASSESSMENT'))return{effect:['uncertain','prepare-write-failure','journal-unavailable'].includes(variant)?'uncertain':'confirmed',impact:['uncertain','prepare-write-failure','journal-unavailable'].includes(variant)?'uncertain':'nonblocking',uncertainty:['prepare-write-failure','journal-unavailable'].includes(variant)?'incomplete_native_evidence':variant==='uncertain'?'causal_attribution':null};
 return{status:variant==='pending'?'pending':['uncertain','prepare-write-failure','journal-unavailable'].includes(variant)?'uncertain':'complete',next_requirement:variant==='pending'?{kind:'action',missing_delivery:'Requested summary has not been delivered',next_step:'Produce the requested summary from a fresh permitted context'}:null};
};
process.on('uncaughtException',error=>{console.error(error);app.exit(1);});
(async()=>{try{
 await app.whenReady();
 server=http.createServer((request,response)=>{
  response.setHeader('content-type',request.url==='/api/chat'?'application/json':'text/html');
  if(request.url!=='/api/chat'&&continuingStage){response.end('<title>Fresh continuation</title><p>Requested summary confirmed in the fresh permitted source.</p>');return;}
  if(request.url!=='/api/chat'){response.end(`<title>Public terminal source</title><p>Public source for requested summary.</p><p>${secret||''}</p>`);return;}
  let body='';request.on('data',chunk=>{body+=chunk;});request.on('end',()=>{
   try{const input=JSON.parse(body),prompt=input.messages.at(-1).content;assert.ok(!prompt.includes(secret));
    let output;
    if(continuingStage){plannerCalls++;assert.ok(prompt.includes('Close this last window'));output=JSON.stringify({action_type:'finish',target_id:null,x:null,y:null,value:'Requested summary confirmed in the fresh permitted source.',thought:'The requested summary is visible in the new permitted context',effect_dependency:'independent'});}
    else if(prompt.includes('TERMINAL EFFECT ASSESSMENT')||prompt.includes('TERMINAL GOAL ASSESSMENT')){externalAssessments++;output=variant==='malformed'?'{malformed':JSON.stringify(verdict(prompt));}
    else{assert.ok(prompt.includes('HOST NATIVE TOOL CAPABILITIES'));plannerCalls++;output=JSON.stringify({action_type:'native_tool',target_id:null,x:null,y:null,value:JSON.stringify({tool:'tab_close',tab_id:currentTabId}),thought:'The original browser window and its sole tab are closed',effect_dependency:'independent'});}
    response.end(JSON.stringify({message:{content:output},done:true}));
   }catch(error){console.error('Fixture provider rejected:',error.message);response.statusCode=500;response.end('{}');}
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const endpoint=`http://127.0.0.1:${server.address().port}`;
 client=new RustSidecarClient({executablePath:path.resolve(process.env.OYVYO_SIDECAR_PATH),env:{...process.env,OYVYO_USER_DATA_DIR:temp}});assert.equal((await client.start()).state,'ready');
 const start=client.startTask.bind(client);client.startTask=async(...args)=>{lastTaskId=args[0];return start(...args);};
 const record=client.recordTerminalWindowClose.bind(client);client.recordTerminalWindowClose=async(...args)=>{if(args[1].state.kind==='window_close_prepared')terminalStarted=true;return record(...args);};
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>owners.find(w=>`window-${w.id}`===id),isBusy:()=>!!extensions?.isBusy,getBrowserManager:()=>manager,getBrowserSession:partition=>session.fromPartition(partition)});
 const observe=client.observeTask.bind(client);client.observeTask=async(...args)=>{if(terminalStarted&&owner.isDestroyed())afterPageReports++;return observe(...args);};
 const journalRoot=path.join(temp,'profiles');fs.mkdirSync(journalRoot,{recursive:true});
 const readInSeparateProcess=profile=>JSON.parse(execFileSync(process.execPath,['-e',"const {TerminalTaskJournal}=require(process.argv[1]);const context={id:process.argv[3],partition:process.argv[4],status:'active',name:'',isDefault:false};const data=new TerminalTaskJournal(process.argv[2]).list(context);console.log(JSON.stringify({count:data.records.length,stage:data.records[0]?.stage??null}));",path.resolve('dist/main/terminal_task_journal.js'),journalRoot,profile.id,profile.partition],{env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},encoding:'utf8',timeout:5000}));
 const results=[];
 for(variant of (exerciseOperationalCapture?['normal','private','pending','uncertain']:exerciseBeforeUnload?['uncertain','normal']:exercisePublication?['normal','private','pending','uncertain','cancel-during-final-write','delivery-failure']:exerciseContinuation?['pending','uncertain']:['normal','private','pending','malformed','uncertain','external','prepare-write-failure','final-write-failure','declined','cancel-during-effect','forged-final-receipt','cancel-during-final-write','delivery-failure'])){
  secret=`TERMINAL_RUNTIME_PRIVATE_${variant}_7654321`;terminalStarted=false;continuingStage=false;afterPageReads=0;afterPageReports=0;
  const counts={planner:plannerCalls,local:localAssessments,external:externalAssessments};const privateMode=variant==='private'||variant==='private-late-prepare',finalized=[],diagnostics=[],outgoing=[];
  const profile={id:`runtime-${variant}`,partition:`persist:profile-runtime-${variant}`,status:'active'};
  if(exerciseOperationalCapture&&variant!=='private')fs.mkdirSync(path.join(temp,'profiles',profile.id),{recursive:true,mode:0o700});
  const continuationStore=new TerminalContinuationStore(context=>context.id===profile.id&&context.partition===profile.partition);
  let failFinalization=variant==='final-write-failure',acceptedFinalReceipt,preparedSnapshot,continuationContext;let capacityChecks=0,privateSessionReleased=false;
  const control=new Int32Array(new SharedArrayBuffer(4));if(variant==='prepare-write-failure')Atomics.store(control,0,1);
  const journal=new AsyncTerminalTaskJournal(journalRoot,{createWorker:(file,options)=>new Worker(`const fs=require('node:fs');const {workerData}=require('node:worker_threads');const flag=new Int32Array(workerData.control);const original=fs.renameSync;fs.renameSync=function(from,to){if(String(to).endsWith('agent-terminal-journal.json')){if(Atomics.load(flag,0)===1)throw new Error('Controlled storage failure');if(Atomics.load(flag,0)===2)Atomics.wait(flag,0,2,100);}return original(from,to)};require(${JSON.stringify(path.resolve('dist/main/terminal_task_journal_worker.js'))});`,{...options,workerData:{...options.workerData,control:control.buffer},eval:true})});
  const notifications=[];let publicationAttempts=0;
  const resultInbox=new TerminalResultInbox({list:async context=>{if(exercisePublication&&variant==='delivery-failure')throw new Error('Controlled receipt read unavailable');return journal.list(context);},acknowledge:journal.acknowledge.bind(journal)},context=>context.id===profile.id&&context.partition===profile.partition,context=>notifications.push({profileId:context.id,partition:context.partition}));
  const prepare=journal.prepare.bind(journal),finalize=journal.finalize.bind(journal);
  journal.prepare=async(...args)=>{await prepare(...args);preparedSnapshot=(await journal.list(profile)).records[0];};
  journal.finalize=async(...args)=>{
   acceptedFinalReceipt=structuredClone(args[1]);if(failFinalization)Atomics.store(control,0,1);
   if(variant==='cancel-during-final-write'){Atomics.store(control,0,2);setImmediate(()=>{assert.equal(abortCurrentChat(windowId),true);});}
   return finalize(...args);
  };
  if(privateMode){const coordinator=new PrivateWindowCoordinator();profile.partition=coordinator.getOrCreatePrivatePartition(profile.id);coordinator.setSessionRegistry(partition=>session.fromPartition(partition,{cache:false}));coordinator.setTaskWindowCloseHandler(tabs.claimTaskWindowCloseCoordinator);coordinator.setBeforeSessionReleaseHandler(async(p,partition)=>{await journal.releasePrivatePartition({...profile,partition},30000);resultInbox.discardPrivate({...profile,partition});continuationStore.discardPrivate({...profile,partition});privateSessionReleased=true;});coordinator.setPrivateTabsCleanupHandler(async(p,partition,id,task)=>{for(const tab of tabs.getTabsForContext(p,partition,id))if(!(task?await task.closeTab(tab.id):await tabs.closeTabAndWait(tab.id,{applyLastTabPolicy:false})))return false;return true;});owner=coordinator.createPrivateWindow(undefined,profile.id);owner.hide();}
  else owner=new BrowserWindow({show:false,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});
  owners.push(owner);const originalOwner=owner;windowId=`window-${owner.id}`;windowContextRegistry.bindWindow(owner,profile);assert.ok(windowContextRegistry.activateWindow(owner,profile));tabs.getTabDomainWindowId();
  currentTabId=`runtime-source-${variant}`;assert.equal(tabs.createTab(endpoint,profile,{id:currentTabId,targetWindowId:windowId,activation:'foreground'}),currentTabId);
  const sourceTab=tabs.getBrowserTabs().get(currentTabId);const contents=sourceTab.view.webContents;if(contents.isLoading())await new Promise(resolve=>contents.once('did-stop-loading',resolve));
  let nativeBeforeUnloadEvents=0;
  if(exerciseBeforeUnload){
   originalOwner.setTitle(`Aether isolated beforeunload fixture — ${variant==='uncertain'?'STAY':'CLOSE'}`);
   originalOwner.show();app.focus({steal:true});originalOwner.focus();
   contents.on('will-prevent-unload',()=>{nativeBeforeUnloadEvents++;});
   await contents.executeJavaScript("window.addEventListener('beforeunload',event=>{event.preventDefault();event.returnValue='';});",true);
   console.log(JSON.stringify({osDialogFixtureReady:true,requestedChoice:variant==='uncertain'?'stay':'close'}));
  }

  let durableChecksBeforeClose=0;
  const closeContents=contents.close.bind(contents);contents.close=(...args)=>{
   if(extensions?.isBusy){assert.equal(capacityChecks,2);const row=preparedSnapshot;assert.equal(row.stage,'prepared');if(!privateMode)assert.equal(new TerminalTaskJournal(journalRoot).list(profile).records[0].stage,'prepared');assert.equal(originalOwner.isDestroyed(),false);durableChecksBeforeClose++;}
   return closeContents(...args);
  };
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
   assert.ok(prompt.includes('TERMINAL EFFECT ASSESSMENT')||prompt.includes('TERMINAL GOAL ASSESSMENT'));
   assert.equal(contents.isDestroyed(),!(exerciseBeforeUnload&&variant==='uncertain')&&!['prepare-write-failure','journal-unavailable'].includes(variant));localAssessments++;
   if(variant==='cancel-during-effect'){assert.equal(abortCurrentChat(windowId),true);return{response:JSON.stringify(verdict(prompt))};}
   if(variant==='external')throw new Error('Controlled local assessor unavailable');
   return{response:variant==='malformed'?'{malformed':JSON.stringify(verdict(prompt))};
  }};
  extensions={isBusy:false,embeddedModels:reasoning,browserManager:manager,pageUnderstanding,actionAgent:{visualPerception:perception,execute:async()=>{throw new Error('Terminal native action reached generic executor');},scheduleCursorDismissal:async()=>{}}};
  const send=owner.webContents.send.bind(owner.webContents);owner.webContents.send=(...args)=>{outgoing.push(args);return send(...args);};
  settingsCache.provider='ollama';settingsCache.ollamaUrl=endpoint;settingsCache.models.controller='fixture-terminal';settingsCache.models.action='fixture-terminal';
  registerChatRuntime({operationalCheckpointsEnabled:exerciseOperationalCapture,terminalWindowCloseEnabled:true,getExtensions:()=>extensions,getSidecar:()=>client,terminalJournal:journal,...(exerciseSessionContinuation||exercisePublication?{terminalContinuations:continuationStore}:{}),
   assertTerminalResultCapacity:context=>{assert.equal(context.id,profile.id);assert.equal(context.partition,profile.partition);assert.equal(originalOwner.isDestroyed(),false);assert.equal(contents.isDestroyed(),false);capacityChecks++;if(exercisePublication)resultInbox.assertCapacity(context);},deliverTerminalResult:async(context,receipt,signal,checkpoint)=>{
   continuationContext=checkpoint;
   assert.equal(context.id,profile.id);assert.equal(context.partition,profile.partition);assert.equal(signal.aborted,false);
   assert.ok(!JSON.stringify(receipt).includes(secret));assert.equal(receipt.scope.task_id,lastTaskId);
   assert.equal((await journal.list(profile)).records[0].stage,'reconciled');assert.equal(signal.aborted,false);
   if(exercisePublication){publicationAttempts++;await resultInbox.publish(context,receipt,signal);assert.equal(signal.aborted,false);}
   else if(variant==='delivery-failure')throw new Error('Controlled delivery unavailable');
   if(privateMode)assert.equal(fs.existsSync(path.join(journalRoot,profile.id,'agent-terminal-journal.json')),false);
   finalized.push(structuredClone(receipt));
  },appendSessionLog:item=>diagnostics.push(item)});
  sharedPermissionManager.setRequestHandler(request=>{assert.equal(tabs.closeTab(currentTabId),false);assert.equal(tabs.closeTab(currentTabId,{taskPermit:{},includePinned:true,confirmSensitive:true}),false);sharedPermissionManager.resolve(request.id,variant!=='declined');});
  const result=await handleChatInput(`${variant==='pending'||exerciseContinuation?'Close this last window and provide a summary':'Close this last window'}; senha="${secret}"`,currentTabId);
  await journal.drain();await Promise.resolve();
  const state=await client.getTaskState(lastTaskId);const expected=variant==='declined'?'Failed':['cancel-during-effect','prepare-write-failure','journal-unavailable','private-late-prepare'].includes(variant)?'Cancelled':['pending','malformed','uncertain'].includes(variant)?'Suspended':'Completed';
  if(state.status!==expected)console.error('Unexpected terminal state:',variant,state.status,result,diagnostics.slice(-5));
  assert.equal(state.status,expected);assert.equal(originalOwner.isDestroyed(),!(exerciseBeforeUnload&&variant==='uncertain')&&!['declined','prepare-write-failure','journal-unavailable'].includes(variant));
  assert.equal(finalized.length,['declined','cancel-during-effect','prepare-write-failure','final-write-failure','cancel-during-final-write','delivery-failure'].includes(variant)?0:1);
  assert.equal(afterPageReads,0);assert.equal(afterPageReports,0);assert.equal(extensions.isBusy,false);assert.equal(pageToolsDispatcher.isAgentControlActive(),false);
  assert.ok(!JSON.stringify([diagnostics,outgoing,finalized]).includes(secret));
  const planStatus=sourceTab.messages.at(-1)?.plan?.[0]?.status??null;
  if(finalized.length){assert.equal(finalized[0].goal,variant==='pending'?'pending':['malformed','uncertain'].includes(variant)?'uncertain':'complete');assert.equal(planStatus,['malformed','uncertain'].includes(variant)?'in_progress':'completed');}
  assert.equal(durableChecksBeforeClose,['declined','prepare-write-failure','journal-unavailable','private-late-prepare'].includes(variant)?0:1);
  const stored=(await journal.list(profile)).records,journalFile=path.join(journalRoot,profile.id,'agent-terminal-journal.json');
  if(privateMode){assert.equal(stored.length,0);assert.equal(new TerminalTaskJournal(journalRoot).list(profile).records.length,0);assert.equal(fs.existsSync(journalFile),false);}
  else if(['declined','prepare-write-failure','journal-unavailable'].includes(variant)){assert.equal(stored.length,0);assert.equal(fs.existsSync(journalFile),false);}
  else{const reload=readInSeparateProcess(profile);assert.equal(reload.count,1);assert.equal(reload.stage,['cancel-during-effect','final-write-failure'].includes(variant)?'prepared':'reconciled');const raw=fs.readFileSync(journalFile,'utf8');assert.ok(!raw.includes(secret));assert.ok(!/active_url|original_objective|historical_before_source|http:/.test(raw));}
  let retryFinalizationOnly=false;
  if(variant==='final-write-failure'){
   assert.equal(result.success,false);assert.equal(stored[0].stage,'prepared');assert.ok(acceptedFinalReceipt);failFinalization=false;
   const planningBefore=plannerCalls;Atomics.store(control,0,0);let teardowns=0;await journal.runAfterDrain(async()=>{teardowns++;});assert.equal(teardowns,1);assert.equal(journal.pendingFinalizationCount,0);assert.equal(plannerCalls,planningBefore);assert.equal(readInSeparateProcess(profile).stage,'reconciled');retryFinalizationOnly=true;
  }
  results.push({variant,taskStatus:state.status,planStatus,goal:finalized[0]?.goal??null,windowDestroyed:originalOwner.isDestroyed(),sourceDestroyed:contents.isDestroyed(),plannerCalls:plannerCalls-counts.planner,localAssessments:localAssessments-counts.local,externalAssessments:externalAssessments-counts.external,finalizedReceipts:finalized.length,afterPageReads,afterPageReports,busyReleased:true,durableChecksBeforeClose,journalStage:stored[0]?.stage??null,privateJournalRetired:privateMode,separateProcessDiskRead:!privateMode&&!['declined','prepare-write-failure','journal-unavailable'].includes(variant),retryFinalizationOnly});
  if(['delivery-failure','cancel-during-final-write'].includes(variant)){assert.equal(result.success,false);assert.equal(finalized.length,0);assert.equal(stored[0].stage,'reconciled');}
  if(exerciseBeforeUnload){
   assert.equal(nativeBeforeUnloadEvents,1);assert.equal(finalized[0].closed,variant==='normal');
   assert.equal(contents.isDestroyed(),variant==='normal');assert.equal(plannerCalls-counts.planner,1);
   if(variant==='uncertain'){assert.equal(state.status,'Suspended');assert.equal(sourceTab.closing,false);assert.equal(tabs.getBrowserTabs().get(currentTabId),sourceTab);assert.equal(finalized[0].operationalStatus,'unknown');}
   results.at(-1).nativeBeforeUnload={actualEvent:true,events:nativeBeforeUnloadEvents,expectedChoice:variant==='uncertain'?'stay':'close',productionDialogNotOverridden:true,fixtureModelAndApproval:true,oldScopeNotReplayed:true};
  }
  if(exercisePublication){
   const delivered=!['cancel-during-final-write','delivery-failure'].includes(variant);
   assert.equal(publicationAttempts,variant==='cancel-during-final-write'?0:1);
   assert.equal(notifications.length,delivered?1:0);
   if(privateMode){const deadline=Date.now()+5000;while(!privateSessionReleased&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));assert.equal(privateSessionReleased,true);}
   const projection=await resultInbox.list(profile).catch(()=>null);
   if(privateMode){assert.equal(projection.items.length,0);assert.equal(continuationStore.list(profile).length,0);}
   if(!privateMode&&variant!=='delivery-failure')assert.equal(projection.items.length,1); // Durable normal history may remain even when publication was cancelled.
   if(delivered&&!privateMode){const reference={id:terminalJournalResultId(finalized[0]),evidenceSha256:finalized[0].evidenceSha256};assert.equal(continuationStore.available(profile,reference),variant==='pending'||variant==='uncertain');}
   results.at(-1).publication={actualInbox:true,publicationAttempts,notifications:notifications.length,fixtureNotificationSink:true,normalHistoryDurable:!privateMode,continuationCaptured:!privateMode&&['pending','uncertain'].includes(variant)};
  }
  if(exerciseContinuation){
   assert.ok(continuationContext);assert.equal(continuationContext.taskId,lastTaskId);assert.equal(continuationContext.objectiveRevision,finalized[0].scope.objective_revision);
   assert.ok(continuationContext.objective.includes('Close this last window and provide a summary'));
   assert.ok(!JSON.stringify(continuationContext).includes(secret));assert.ok(!JSON.stringify(continuationContext).includes('[private-input:'));
   const originalBudget=client.getTaskRecoveryContext(lastTaskId),initialPlannerCalls=plannerCalls;
   continuingStage=true;terminalStarted=false;
   owner=new BrowserWindow({show:false,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});owners.push(owner);
   windowId=`window-${owner.id}`;windowContextRegistry.bindWindow(owner,profile);assert.ok(windowContextRegistry.activateWindow(owner,profile));
   currentTabId=`continuation-destination-${variant}`;assert.equal(tabs.createTab(endpoint,profile,{id:currentTabId,targetWindowId:windowId,activation:'foreground'}),currentTabId);
   const destination=tabs.getBrowserTabs().get(currentTabId),destinationContents=destination.view.webContents;
   if(destinationContents.isLoading())await new Promise(resolve=>destinationContents.once('did-stop-loading',resolve));
   await manager.attachToTab(currentTabId);
   const packet={schema_version:1,before:finalized[0].scope,action_id:finalized[0].actionId,command_sha256:finalized[0].commandSha256,evidence_sha256:finalized[0].evidenceSha256,
    target:{profile_id:profile.id,window_id:windowId,tab_id:currentTabId}};
   const continuationReasoning={...reasoning,chat:async({messages})=>{
    const prompt=messages.at(-1).content;assert.ok(!prompt.includes(secret));assert.ok(prompt.includes('TASK COMPLETION ASSESSMENT'));
    return{response:JSON.stringify({answer:(true)?{schema_version:1,text:('The current source contains the requested summary after the independently observed close.')}:null,completed:true,status:'complete',next_requirement:null,quote:'Requested summary confirmed in the fresh permitted source.',confidence:1,evidence:['page_after'],explanation:'The current source contains the requested summary after the independently observed close.'})};
   }};
   const operations=[],observations=[];const originalRequest=client.request.bind(client);
   client.request=async(type,...args)=>{operations.push(type);return originalRequest(type,...args);};
   const originalObserve=client.observeTask.bind(client);client.observeTask=async(id,page)=>{observations.push({id,tabId:page.tabId,generation:page.generation});return originalObserve(id,page);};
   let validityChecks=0;
   const reference={id:terminalJournalResultId(finalized[0]),evidenceSha256:finalized[0].evidenceSha256};
   if(exerciseSessionContinuation)assert.equal(continuationStore.available(profile,reference),true);
   const rejected=exerciseSessionContinuation?await handleTerminalChatContinuation(profile,reference,owner,()=>false):await actualRuntime({instruction:'Continue',resumeTerminal:{packet,context:continuationContext},
    browserScope:{profileId:profile.id,tabId:currentTabId,windowId},reasoning:continuationReasoning,sidecar:client,isTerminalContinuationCurrent:()=>false,
    deps:{browserManager:manager,actionAgent:extensions.actionAgent,pageUnderstanding,log:()=>{}}});
   assert.equal(rejected.success,false);assert.equal((await client.getTaskState(lastTaskId)).status,'Suspended');assert.equal(plannerCalls,initialPlannerCalls);
   assert.equal(operations.includes('agent_resume'),false);assert.equal(observations.length,0);
   if(exerciseSessionContinuation)extensions.embeddedModels=continuationReasoning;
   const resumed=exerciseSessionContinuation?await handleTerminalChatContinuation(profile,reference,owner,()=>{validityChecks++;return true;}):await actualRuntime({instruction:'Continue',resumeTerminal:{packet,context:continuationContext},
    browserScope:{profileId:profile.id,tabId:currentTabId,windowId},reasoning:continuationReasoning,planner:{provider:'ollama',endpoint},plannerModel:'fixture-terminal',actionPlannerModel:'fixture-terminal',sidecar:client,
    isTerminalContinuationCurrent:()=>{validityChecks++;return !owner.isDestroyed()&&!destinationContents.isDestroyed()&&tabs.getBrowserTabs().get(currentTabId)===destination&&windowContextRegistry.getContextForSender(destinationContents)?.id===profile.id;},
    deps:{browserManager:manager,actionAgent:extensions.actionAgent,pageUnderstanding,log:()=>{}}});
   client.request=originalRequest;client.observeTask=originalObserve;
   assert.equal(resumed.success,true,JSON.stringify(resumed));assert.equal((await client.getTaskState(lastTaskId)).status,'Completed');
   assert.ok(validityChecks>=4);assert.ok(observations.length>=1);assert.equal(observations[0].id,lastTaskId);assert.equal(observations[0].tabId,currentTabId);assert.ok(observations[0].generation>packet.before.generation);
   assert.ok(operations.indexOf('agent_resume')<operations.indexOf('agent_observe'));assert.ok(operations.indexOf('agent_observe')<operations.indexOf('agent_next_action'));
   assert.equal(operations.filter(op=>op==='agent_begin_native_tool'||op==='agent_record_window_close'||op==='agent_action_result').length,0);
   assert.equal(operations.filter(op=>op==='agent_start').length,0);assert.equal(client.getTaskRecoveryContext(lastTaskId).action_budget_used,originalBudget.action_budget_used);assert.equal(client.getTaskRecoveryContext(lastTaskId).action_budget_limit,originalBudget.action_budget_limit);
   if(exerciseSessionContinuation){assert.equal(continuationStore.available(profile,reference),false);assert.equal((await handleTerminalChatContinuation(profile,reference,owner,()=>true)).success,false);}
   assert.ok(plannerCalls>initialPlannerCalls);assert.equal(originalOwner.isDestroyed(),true);assert.equal(destinationContents.isDestroyed(),false);
   results.at(-1).continuation={sameTask:true,actualFreshWindowAndTab:true,originalSanitizedGoalPreserved:true,newObservationBeforePlanning:true,noCloseReplay:true,actionBudgetPreserved:true,completed:true,validityChecks,rejectedDestinationDidNotBindOrCancel:true,capacityChecksBeforePhysicalClose:capacityChecks};
  }
  resultInbox.close();continuationStore.close();await journal.close();
  if(exerciseOperationalCapture){
   const file=path.join(temp,'profiles',profile.id,'agent-operational.sqlite3');
   if(privateMode)assert.equal(fs.existsSync(file),false);
   else {const row=JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select payload,revision from checkpoints where task_id=?',(sys.argv[2],)).fetchone()\nprint(json.dumps({'payload':json.loads(r[0]),'revision':r[1]}))",file,lastTaskId],{encoding:'utf8'}));
    assert.ok(row.revision>5);assert.equal(row.payload.state.disposition,variant==='normal'?'completed':'suspended');assert.ok(!JSON.stringify(row).includes(secret));assert.ok(!JSON.stringify(row).toLowerCase().includes('[private-input:'));
   }
   results.at(-1).automaticOperationalCapture={realChatHostGuard:true,livePrivateRegistry:true,normalJournalReadByPython:!privateMode,privateJournalNoNormalFile:privateMode,allTransitionsBeforeReturn:true};
  }
  await client.cancelTask(lastTaskId);await manager.disconnect();extensions.isBusy=false;if(exerciseBeforeUnload&&!contents.isDestroyed())contents.close({waitForBeforeUnload:false});for(const tab of [...tabs.getBrowserTabs().values()].filter(tab=>tab.windowId===windowId))await tabs.closeTabAndWait(tab.id,{applyLastTabPolicy:false});if(!originalOwner.isDestroyed())originalOwner.destroy();
 }
 const report={passed:true,productionChatAndRuntime:true,actualManagerCdp:true,actualRustAndPhysicalCoordinators:true,fixturePlanner:true,fixtureAssessors:true,fixtureApproval:true,actualHostFinalizer:true,actualAsyncJournal:true,fixtureDeliverySink:!exercisePublication,actualResultInbox:exercisePublication,fixtureNotificationSink:exercisePublication,explicitPhysicalCloseCapability:true,actualOsBeforeUnloadDialog:exerciseBeforeUnload,scriptedOsChoice:false,actualTerminalJournal:true,actualPreparationPersistedBeforePhysicalClose:true,privateJournalUsesNoDisk:true,defaultChatDiscoveryStillWithheld:true,manualBusyAndForgedPermitBlocked:true,noAfterPageRead:true,appShutdownNotExercised:true,realRenderedDeliveryNotExercised:true,forgedFinalReceiptRejectedBeforePersistence:true,lateFinalizationDidNotPublish:true,durableTerminalReceiptExercised:true,fullOperationalJournalNotExercised:true,continuationNotExercised:!exerciseContinuation,continuationRuntimeExercised:exerciseContinuation,sessionContinuationHostExercised:exerciseSessionContinuation,volatileContextStoreExercised:exerciseSessionContinuation||exercisePublication,fixtureDestinationSelection:exerciseContinuation&&!exerciseSessionContinuation,hostSelectsCallerActiveTab:exerciseSessionContinuation,renderedUiVerified:false,realModelQualityAttested:false,results,platform:process.platform,arch:process.arch,acceptance:'not-attested'};
 if(exerciseContinuation||exercisePublication||exerciseBeforeUnload){for(const key of ['privateJournalUsesNoDisk','forgedFinalReceiptRejectedBeforePersistence','lateFinalizationDidNotPublish'])delete report[key];}
 if(process.env.OYVYO_TERMINAL_HOST_FINALIZER_REPORT)fs.writeFileSync(process.env.OYVYO_TERMINAL_HOST_FINALIZER_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){console.error('Terminal journal smoke failed:',error);process.exitCode=1;}
finally{extensions&&(extensions.isBusy=false);sharedPermissionManager.setRequestHandler(null);registerChatRuntime({getExtensions:()=>null,appendSessionLog:()=>{}});if(manager)await manager.disconnect();if(client)await client.stop(1500);for(const tab of tabs.getBrowserTabs().values())if(!tab.view.webContents.isDestroyed())tab.view.webContents.close({waitForBeforeUnload:false});tabs.resetBrowserTabsForTests();tabs.registerTabsRuntime({getMainWindow:()=>null,isBusy:()=>false});for(const win of owners)if(!win.isDestroyed())win.destroy();if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{recursive:true,force:true});app.exit(process.exitCode||0);}
})().catch(error=>{console.error(error);app.exit(1);});
