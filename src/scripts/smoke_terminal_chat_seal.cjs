/* Production chat host preparation + private store + physical coordinators/Rust receipts.
 * The task runtime is replaced by a controlled driver: this is NOT production terminal routing. */
require('ts-node/register/transpile-only');
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
app.on('window-all-closed',()=>{});
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-terminal-coordinators-'));app.setPath('userData',temp);
const tabs=require('../../dist/main/tabs');
const {attachNormalWindowCloseCoordinator}=require('../../dist/main/window_close_coordinator');
const {PrivateWindowCoordinator}=require('../../dist/security/private_window/private_window_coordinator');
const {windowContextRegistry}=require('../../dist/profiles/window_context_registry');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const runtime=require('../../dist/core/browser_task_runtime');
let fixtureRuntime;
runtime.runBrowserTask=options=>fixtureRuntime(options);
const {handleChatInput,registerChatRuntime}=require('../../dist/main/chat');
const {settingsCache}=require('../../dist/main/settings');
const {agentShutdownBarrier}=require('../../dist/main/agent_shutdown_barrier');
let server,client,currentTabId,owner,busy=true;const owners=[];
process.on('uncaughtException',error=>{console.error(error);app.exit(1);});
(async()=>{try{
 await app.whenReady();
 server=http.createServer((request,response)=>{
  response.setHeader('content-type',request.url==='/api/chat'?'application/json':'text/html');
  if(request.url!=='/api/chat'){response.end('<title>Controlled original source</title><p>Public terminal source</p>');return;}
  let body='';request.on('data',chunk=>{body+=chunk;});request.on('end',()=>{
   try{JSON.parse(body);response.end(JSON.stringify({message:{content:JSON.stringify({action_type:'native_tool',target_id:null,x:null,y:null,value:JSON.stringify({tool:'tab_close',tab_id:currentTabId}),thought:'Original window and its tab are closed',effect_dependency:'independent'})},done:true}));}
   catch{response.statusCode=500;response.end('{}');}
  });
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const endpoint=`http://127.0.0.1:${server.address().port}`;
 client=new RustSidecarClient({executablePath:path.resolve(process.env.OYVYO_SIDECAR_PATH),env:{...process.env,OYVYO_USER_DATA_DIR:temp}});assert.equal((await client.start()).state,'ready');
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>owners.find(w=>`window-${w.id}`===id),isBusy:()=>busy,getBrowserSession:partition=>session.fromPartition(partition)});
 const results=[];
 for(const variant of ['normal','private','persist-error']){
  const privateMode=variant.startsWith('private'),cancel=new AbortController();let persisted=0,errors=0,prepared=0,downloadChoices=0,coordinator;
  const profile={id:`terminal-${variant}`,partition:`persist:profile-terminal-${variant}`,status:'active'};
  if(privateMode){
   coordinator=new PrivateWindowCoordinator();profile.partition=coordinator.getOrCreatePrivatePartition(profile.id);coordinator.setSessionRegistry(partition=>session.fromPartition(partition,{cache:false}));
   coordinator.setTaskWindowCloseHandler(tabs.claimTaskWindowCloseCoordinator);
   coordinator.setPrivateTabsCleanupHandler(async(profileId,partition,windowId,task)=>{
    const owned=tabs.getTabsForContext(profileId,partition,windowId);
    for(const tab of owned){if(!(task?await task.closeTab(tab.id):await tabs.closeTabAndWait(tab.id,{applyLastTabPolicy:false})))return false;}
    return true;
   });
   if(variant==='private-cancel-download'){
    coordinator.setActivePrivateDownloadsCountProvider(()=>1);
    coordinator.setDownloadClosureHandler(async()=>{downloadChoices++;cancel.abort();await new Promise(resolve=>setTimeout(resolve,20));return 'continue';});
   }
   owner=coordinator.createPrivateWindow(undefined,profile.id);owner.hide();
  }else owner=new BrowserWindow({show:false,webPreferences:{partition:profile.partition,sandbox:true,contextIsolation:true,nodeIntegration:false}});
  owners.push(owner);const originalOwner=owner,windowId=`window-${owner.id}`;
  windowContextRegistry.bindWindow(owner,profile);assert.ok(windowContextRegistry.activateWindow(owner,profile));tabs.getTabDomainWindowId();
  currentTabId=tabs.createTab(endpoint,profile,{id:`source-${variant}`,targetWindowId:windowId,activation:'foreground'});assert.ok(currentTabId);
  const contents=tabs.getBrowserTabs().get(currentTabId).view.webContents;
  if(contents.isLoading())await new Promise(resolve=>contents.once('did-stop-loading',resolve));
  if(!privateMode)attachNormalWindowCloseCoordinator(owner,{capture:()=>{
   const originalIds=[...tabs.getBrowserTabs().values()].filter(tab=>tab.windowId===windowId).map(tab=>tab.id);assert.deepEqual(originalIds,[currentTabId]);
   return {tabIds:originalIds,persist:async()=>{persisted++;assert.ok(contents.isDestroyed());assert.equal(originalOwner.isDestroyed(),false);if(variant==='cancel-persist'){cancel.abort();await new Promise(resolve=>setTimeout(resolve,20));}if(variant==='persist-error')throw new Error('Controlled persistence failure');}};
  },onRefused:async()=>{},onError:()=>{errors++;}});
  tabs.setTabPreferences({lastTabPolicy:'close-window'},profile.id);
  const taskId=`task-${variant}`;const secret=`TERMINAL_HOST_ONLY_${variant}_987654`;
  const sends=[],diagnostics=[];let protection,terminalInputs,lateLog,lateProgress,sealObserved=false;
  const originalSend=originalOwner.webContents.send.bind(originalOwner.webContents);
  originalOwner.webContents.send=(...args)=>{sends.push(args);return originalSend(...args);};
  const manager={attachToTab:async()=>{},disconnect:async()=>{}};
  const embedded={pinActiveTask:()=>{},unpinActiveTask:()=>{},ensureReady:async()=>true,setChatOpen:()=>{}};
  const extensions={isBusy:false,browserManager:manager,embeddedModels:embedded,aiControl:{getMode:()=> 'AI'},actionAgent:{visualPerception:{unmarkElements:async()=>{}},scheduleCursorDismissal:async()=>{}}};
  settingsCache.provider='ollama';settingsCache.ollamaUrl=endpoint;settingsCache.models.controller='fixture-terminal';
  registerChatRuntime({getExtensions:()=>extensions,getSidecar:()=>client,terminalJournal:{prepare:()=>{},forgetPrivateRecord:()=>{}},appendSessionLog:item=>diagnostics.push(item)});
  fixtureRuntime=async options=>{
   options.privateInputs.bindTask(taskId);terminalInputs=options.privateInputs;lateLog=options.deps.log;lateProgress=options.deps.progress;options.onTaskStarted();
   assert.equal(options.privateInputs.hasValues,true);
   assert.ok(!options.instruction.includes(secret));
   await client.startTask(taskId,'Close this last window',privateMode,profile.id,currentTabId,'direct_local_action',40,[],undefined,windowId);
  const page=await contents.executeJavaScript('({title:document.title,text:document.body.innerText})');
  const observation=await client.observeTask(taskId,{profileId:profile.id,tabId:currentTabId,generation:1,url:contents.getURL(),title:page.title,pageText:page.text,fields:[],nodes:[]});
  const scope={task_id:taskId,profile_id:profile.id,tab_id:currentTabId,window_id:windowId,objective_revision:1,generation:1,observation_fingerprint:observation.observationFingerprint};
  const context={scope,available_tools:['tab_close'],scoped_tabs:[currentTabId]};
  const decision=await client.nextTaskAction(taskId,{profileId:profile.id,tabId:currentTabId},{provider:'ollama',endpoint,model:'fixture-terminal'},5000,undefined,undefined,context);
  assert.equal(decision.kind,'action');await client.resolveTaskActionPermission(taskId,1,decision.action.actionId,true);const dispatch=await client.beginNativeToolAction(context,decision.action);
  // A manual mutation remains blocked while the admitted task is allowed through its private permit.
  assert.equal(await tabs.closeTabAndWait(currentTabId),false);assert.equal(contents.isDestroyed(),false);
  const invalid=await tabs.closeLastWindowForTask(scope,{...dispatch,command_sha256:'0'.repeat(64)},()=>true,async()=>{throw new Error('Invalid receipt entered preparation');},cancel.signal);assert.equal(invalid.status,'denied');
  if(variant==='cancel-before')cancel.abort();
  const result=await tabs.closeLastWindowForTask(scope,dispatch,()=>{if(variant==='cancel-current'){cancel.abort();return new Promise(()=>{});}return !cancel.signal.aborted;},async packet=>{
   prepared++;const ack=await client.recordTerminalWindowClose(decision.action,packet);
   assert.equal(contents.isDestroyed(),false);
   options.deps.progress({type:'suspended',taskId,objective:'Controlled prior checkpoint',strategy:'Controlled checkpoint',objectiveRevision:1,stepCount:1,reason:'global_action_budget'});
   protection=await options.onTerminalWindowPrepared(ack,options.privateInputs);
   assert.equal(await options.onTerminalWindowPrepared(structuredClone(ack),options.privateInputs),protection);
   assert.equal(protection.signal.aborted,false);
   const guidance=await handleChatInput('Late guidance',currentTabId);assert.equal(guidance.success,false);assert.equal(guidance.queued,undefined);
   const sendCount=sends.length;
   options.deps.progress({type:'phase',phase:'terminal-reconciliation',message:secret});
   options.deps.progress({type:'suspended',taskId,objective:secret,strategy:secret,objectiveRevision:1,stepCount:1,reason:'global_action_budget'});
   options.deps.log({event:'terminal-fixture',detail:secret});
   assert.equal(sends.length,sendCount);assert.equal(options.privateInputs.hasValues,false);
   assert.throws(()=>options.privateInputs.prepare('continue'));
   await assert.rejects(()=>options.onTerminalWindowPrepared({...ack,action_id:'different-action'},options.privateInputs));
   sealObserved=true;
   if(variant==='cancel-preparation'){cancel.abort();await new Promise(()=>{});}
   if(variant==='navigation-before')await contents.loadURL(endpoint+'/changed');
   if(variant==='policy-before')tabs.setTabPreferences({lastTabPolicy:'new-tab'},profile.id);
   if(variant==='inventory-before')tabs.createTab('about:blank',profile,{id:`extra-${variant}`,targetWindowId:windowId,activation:'background'});
   return variant==='wrong-preparation-ack'?{...ack,action_id:'other-action'}:ack;
  },cancel.signal);
  if(['cancel-persist','private-cancel-download'].includes(variant))await new Promise(resolve=>setTimeout(resolve,40));
  if(variant==='private-cancel-download')assert.equal(coordinator.isTransientHostActive(profile.id),false);
  const closed=['normal','private'].includes(variant);assert.equal(originalOwner.isDestroyed(),closed);assert.equal(result.status,closed?'dispatched':['cancel-before','cancel-current'].includes(variant)?'denied':'unknown');
  let goalStatus;
  if(result.evidence){
   const recorded=await client.recordTerminalWindowClose(decision.action,result.evidence);assert.equal(recorded.closed,closed);
   await client.assessTerminalWindowClose(decision.action,result.evidence,{kind:'effect',assessor:closed?'local_reasoning':'runtime_invalidation',effect:closed?'confirmed':'uncertain',impact:closed?'nonblocking':'uncertain',uncertainty:closed?null:'incomplete_native_evidence'});
   const goal=await client.assessTerminalWindowClose(decision.action,result.evidence,{kind:'goal',assessor:closed?'local_reasoning':'runtime_invalidation',status:closed?'complete':'uncertain',next_requirement:null});assert.equal(goal.state.status,closed?'Completed':'Suspended');goalStatus=goal.state.status;
  }
  const replay=await tabs.closeLastWindowForTask(scope,dispatch,()=>!cancel.signal.aborted,async()=>{throw new Error('Replay entered preparation');});assert.equal(replay.status,'denied');
  if(['cancel-before','cancel-current'].includes(variant))assert.equal(prepared,0);
  if(variant==='normal')assert.equal(persisted,1);
  if(variant==='persist-error')assert.equal(errors,1);
  if(variant==='private-cancel-download')assert.equal(downloadChoices,1);
  results.push({variant,status:result.status,goalStatus,prepared,physicalWindowDestroyed:originalOwner.isDestroyed(),physicalSourceDestroyed:contents.isDestroyed(),persisted,errors,downloadChoices,terminalReadbackAvailable:!!result.evidence,manualBusyCloseBlocked:true,replayRejected:true});
   assert.equal(contents.isDestroyed(),true);assert.equal(originalOwner.isDestroyed(),closed);
   assert.equal(options.privateInputs.sanitizeText(secret),'[redacted]');
   options.deps.progress({type:'phase',phase:'after-close',message:secret});
   return {success:closed,suspended:!closed,reply:`Terminal outcome ${secret}`,mode:'browser',execution:[]};
  };
  const chatResult=await handleChatInput(`Close this last window; senha="${secret}"`,currentTabId);
  assert.equal(chatResult.success,true);assert.equal(sealObserved,true);assert.equal(extensions.isBusy,false);assert.ok(protection.signal.aborted);
  assert.equal(agentShutdownBarrier.isDraining,false);
  assert.ok(!JSON.stringify([sends,diagnostics]).includes(secret));
  if(variant==='persist-error')assert.deepEqual(sends.at(-1),['agent-status',{busy:false,lastAction:'idle'}]);
  assert.equal(terminalInputs.hasValues,false);assert.equal(terminalInputs.sanitizeText(secret),secret);
  const diagnosticsCount=diagnostics.length,sendCount=sends.length;lateLog({event:'late-terminal-fixture',detail:secret});lateProgress({type:'phase',message:secret});assert.equal(diagnostics.length,diagnosticsCount);assert.equal(sends.length,sendCount);
  registerChatRuntime({getExtensions:()=>null,appendSessionLog:()=>{}});
  await client.cancelTask(taskId);busy=false;
  for(const tab of [...tabs.getBrowserTabs().values()].filter(tab=>tab.windowId===windowId))await tabs.closeTabAndWait(tab.id,{applyLastTabPolicy:false});
  if(!originalOwner.isDestroyed())originalOwner.destroy();busy=true;
 }
 const report={passed:true,productionChatHostPreparation:true,productionPrivateStore:true,actualElectronRustAndCoordinators:true,fixtureTaskRuntime:true,fixtureJournalPreparation:true,fixtureBrowserManager:true,fixturePriorCheckpointSeed:true,lateCallbacksExercised:true,survivingOwnerIdleOnly:true,productionTerminalRuntimeRoutingNotExercised:true,fixturePlanner:true,fixtureApproval:true,fixtureAssessors:true,fixturePersistenceHook:true,rendererRetiredBeforeDestruction:true,redactionSurvivesSourceDestruction:true,executionReferencesRevoked:true,protectionReleasedAfterChatCleanup:true,appShutdownNotExercised:true,persistenceNotExercised:true,renderedUiVerified:false,results,platform:process.platform,arch:process.arch,acceptance:'not-attested'};
 if(process.env.OYVYO_TERMINAL_CHAT_SEAL_REPORT)fs.writeFileSync(process.env.OYVYO_TERMINAL_CHAT_SEAL_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){console.error('Terminal chat seal smoke failed:',error);process.exitCode=1;}
finally{busy=false;if(client)await client.stop(1500);for(const tab of tabs.getBrowserTabs().values())if(!tab.view.webContents.isDestroyed())tab.view.webContents.close({waitForBeforeUnload:false});tabs.resetBrowserTabsForTests();tabs.registerTabsRuntime({getMainWindow:()=>null,isBusy:()=>false});for(const win of owners)if(!win.isDestroyed())win.destroy();if(server)await new Promise(resolve=>server.close(resolve));fs.rmSync(temp,{recursive:true,force:true});app.exit(process.exitCode||0);}
})().catch(error=>{console.error(error);app.exit(1);});
