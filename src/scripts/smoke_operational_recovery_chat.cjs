/* Production preload/profile IPC -> physical lease -> chat/runtime -> actual
 * SDK/Rust/SQLite restart and DOM/CDP. Reasoning/planner/initial page are fixtures;
 * no rendered recovery decision UI, real-model quality or installed acceptance. */
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-recovery-chat-'));app.setPath('userData',root);
const tabs=require('../../dist/main/tabs');
const {windowContextRegistry:registry}=require('../../dist/profiles/window_context_registry');
const {claimRecoveryDestination}=require('../../dist/main/operational_recovery_destination');
const {registerOperationalRecoveryIpc}=require('../../dist/main/operational_recovery_ipc');
const {handleOperationalChatRecovery,registerChatRuntime}=require('../../dist/main/chat');
const {settingsCache}=require('../../dist/main/settings');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const {BrowserManager}=require('../../dist/core/browser_manager');
const {VisualPerceptionLayer}=require('../../dist/ai/visual_perception');
const {PageUnderstandingService}=require('../../dist/ai/page_understanding_service');
const {pageToolsDispatcher}=require('../../dist/tools/page_tools_dispatcher');
const profile={id:'recovery-chat',name:'Fixture',partition:'persist:profile-recovery-chat',status:'active',isDefault:true};
let client,server,owner,manager,extensions,executions=0,assessments=0,mode='complete',bound=0;const requests=[];
const read=task=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select revision,payload,checksum from checkpoints where task_id=?',(sys.argv[2],)).fetchone()\nprint(json.dumps({'revision':r[0],'payload':json.loads(r[1]),'sha256':r[2]}))",path.join(root,'profiles/recovery-chat/agent-operational.sqlite3'),task],{encoding:'utf8'}));
const start=async()=>{const c=new RustSidecarClient({executablePath:path.resolve(process.env.OYVYO_SIDECAR_PATH),env:{...process.env,OYVYO_USER_DATA_DIR:root}});assert.equal((await c.start()).state,'ready');const request=c.request.bind(c);c.request=(type,payload,...args)=>{requests.push({type,payload:structuredClone(payload)});return request(type,payload,...args);};return c;};
const ready=async wc=>{if(wc.isLoadingMainFrame())await new Promise(resolve=>wc.once('did-stop-loading',resolve));};
(async()=>{let code=0;try{
 await app.whenReady();server=http.createServer((request,response)=>{
  response.setHeader('content-type',request.url==='/api/chat'?'application/json':'text/html; charset=utf-8');
  if(request.url!=='/api/chat'){response.end('<!doctype html><title>Public recovery fixture</title><p>Public receipt is visible now</p><button>Inspect public panel</button>');return;}
  let body='';request.on('data',c=>body+=c);request.on('end',()=>{JSON.parse(body);response.end(JSON.stringify({message:{content:JSON.stringify({action_type:'click',target_id:1,x:null,y:null,value:null,thought:'Public panel becomes visible',effect_dependency:'independent'})},done:true}));});
 });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const endpoint=`http://127.0.0.1:${server.address().port}`;
 fs.mkdirSync(path.join(root,'profiles/recovery-chat'),{recursive:true});client=await start();
 const storage={kind:'normal',profile_id:profile.id},budget={};
 for(const task of ['saved-complete','saved-error']){
  await client.startTask(task,'Read public receipt',false,profile.id,`old-${task}`,'direct_local_action',40,[],undefined,`window-${task}`,storage);
  await client.observeTask(task,{profileId:profile.id,tabId:`old-${task}`,generation:5,url:endpoint,title:'Public',pageText:'Public panel closed',fields:[],nodes:[{targetId:1,nodeId:'panel',role:'button',name:'Inspect public panel',isActionable:true,boundingBox:{x:1,y:1,width:80,height:20,centerX:41,centerY:11}}]});
  const proposal=await client.nextTaskAction(task,{profileId:profile.id,tabId:`old-${task}`},{provider:'ollama',model:'seed-fixture',endpoint});assert.equal(proposal.kind,'action');
  if(proposal.permission==='ask')await client.resolveTaskActionPermission(task,5,proposal.action.actionId,true);
  await client.writeTaskCheckpoint(task,storage,text=>({text,needs_user_input:false}),{isCurrent:()=>true});budget[task]=read(task).payload.state.budget;assert.ok(budget[task].planning_used>0);
 }
 await client.stop(1500);client=await start();
 owner=new BrowserWindow({show:false,webPreferences:{partition:profile.partition,preload:path.resolve('dist/preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
 registry.bindWindow(owner,profile);assert.equal(registry.activateWindow(owner,profile),true);await owner.loadURL(endpoint+'/shell');
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===`window-${owner.id}`?owner:null,getBrowserSession:p=>session.fromPartition(p),getBrowserManager:()=>manager,isBusy:()=>Boolean(extensions?.isBusy)});
 const id=tabs.createTab(endpoint+'/public',profile,{id:'recovery-tab',targetWindowId:`window-${owner.id}`,activation:'foreground'});tabs.switchToTab(id);const tab=tabs.getBrowserTabs().get(id);await ready(tab.view.webContents);
 manager=new BrowserManager();manager.setActiveTabProvider(target=>!target||target===id?{tabId:id,webContents:tab.view.webContents}:undefined);await manager.attachToTab(id);
 const perception=new VisualPerceptionLayer(manager),pageUnderstanding=new PageUnderstandingService(manager);
 const reasoning={pinActiveTask:()=>{},unpinActiveTask:()=>{},ensureReady:async()=>true,setChatOpen:()=>{},listModels:async()=>[],generate:async()=>({response:''}),chat:async({messages})=>{
  assessments++;const prompt=messages[0].content;
  if(mode==='error')throw new Error('Controlled assessment failure');
  if(prompt.includes('RECOVERY CURRENT IMPACT'))return {response:JSON.stringify({impact:'nonblocking',uncertainty:'Original before content unavailable; historical causality remains uncertain',evidence:['page_after']})};
  assert.ok(prompt.includes('TASK COMPLETION ASSESSMENT'));assert.ok(prompt.includes('historical_effect'));return {response:JSON.stringify({answer:(true)?{schema_version:1,text:('Current page contains the requested public receipt')}:null,status:'complete',completed:true,quote:'Public receipt is visible now',confidence:.99,evidence:['page_after'],explanation:'Current page contains the requested public receipt',next_requirement:null})};
 }};
 extensions={isBusy:false,embeddedModels:reasoning,browserManager:manager,pageUnderstanding,actionAgent:{visualPerception:perception,execute:async()=>{executions++;throw new Error('Historical action must never replay');},scheduleCursorDismissal:async()=>{}}};
 settingsCache.provider='embedded';registerChatRuntime({getExtensions:()=>extensions,getSidecar:()=>client,appendSessionLog:()=>{},operationalCheckpointsEnabled:true});
 const deps={tabs:tabs.getBrowserTabs,activeTab:w=>tabs.getActiveTabIdForWindow(w)??undefined,owner:t=>tabs.getWindowRefForTab(t)??null,registry,partitionOwned:(wc,p)=>wc.session===session.fromPartition(p),interactionSequence:t=>tabs.getTabInteractionSnapshot(t).sequence};
 registerOperationalRecoveryIpc(()=>client,undefined,async(context,entry,window,current)=>{const lease=claimRecoveryDestination(context,window,current,deps);try{const result=await handleOperationalChatRecovery(context,entry,lease);if(lease.signal.aborted)bound++;return result;}finally{lease.release();}});
 assert.equal(await owner.webContents.executeJavaScript('typeof window.electronBrowser.resumeOperationalRecoveryTask'),'function');
 const select=async task=>{const e=(await client.listOperationalRecovery(profile.id)).entries.find(e=>e.task_id===task);return {taskId:e.task_id,revision:e.revision,recordSha256:e.record_sha256};};
 const resume=reference=>owner.webContents.executeJavaScript(`window.electronBrowser.resumeOperationalRecoveryTask(${JSON.stringify(reference)})`);
 const before=requests.length;const ref=await select('saved-complete');const result=await resume(ref);assert.equal(result.success,true,JSON.stringify(tab.messages.at(-1)));
 assert.equal(tab.messages.at(-1).success,true);assert.ok(tab.messages.at(-1).text.includes('Public receipt is visible now'));assert.equal(executions,0);assert.equal(extensions.isBusy,false);assert.equal(pageToolsDispatcher.isAgentControlActive(),false);assert.equal(bound,1);
 const row=read('saved-complete');assert.deepEqual(row.payload.state.budget,budget['saved-complete']);assert.equal(row.payload.state.disposition,'suspended');assert.equal((await client.getTaskState('saved-complete')).status,'Completed');
 const flow=requests.slice(before);assert.equal(flow.filter(r=>r.type==='agent_start'||r.type==='agent_resume'||r.type==='agent_next_action').length,0);assert.equal(flow.filter(r=>r.type==='agent_effect_assessment').length,1);assert.equal(flow.filter(r=>r.type==='agent_completion_assessment').length,1);
 assert.equal(flow.filter(r=>r.type==='agent_checkpoint'&&r.payload.checkpoint?.phase==='commit').length,1);assert.equal((await resume(ref)).success,false);
 mode='error';const failedRef=await select('saved-error');await resume(failedRef);assert.equal(tab.messages.at(-1).success,undefined);assert.equal(executions,0);assert.equal(extensions.isBusy,false);
 const errorRow=read('saved-error');assert.deepEqual(errorRow.payload.state.budget,budget['saved-error']);assert.equal(await client.getTaskState('saved-error'),null);assert.equal((await client.listOperationalRecovery(profile.id)).entries.find(e=>e.task_id==='saved-error').active_owner,false);
 await client.stop(1500);client=await start();const afterRestart=await client.listOperationalRecovery(profile.id);assert.ok(afterRestart.entries.some(e=>e.task_id==='saved-complete'));assert.ok(afterRestart.entries.some(e=>e.task_id==='saved-error'));
 console.log(JSON.stringify({passed:true,actualElectronPreloadProfileIpcChatRuntime:true,actualDomCdpAndPhysicalLease:true,realSdkRustSqliteRestart:true,nonzeroOriginalBudgetPreserved:true,sameTaskIdAndRevision:true,historicalEffectUncertain:true,noHistoricalReplay:true,noNewTaskOrOrdinaryResume:true,completeReceiptStillRecoverableUntilDeliveryConfirmation:true,assessmentFailureReleasesOriginalOwnerWithoutCancellingJournal:true,staleSelectionRefused:true,privateAndLifecycleFullMatrix:false,modelInference:false,renderedRecoveryUi:false,signedInstalledPackage:false,acceptance:'not-attested',assessments,candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(process.env.OYVYO_SIDECAR_PATH)).digest('hex')}));
 }catch(error){code=1;console.error(error);}finally{await manager?.disconnect();await client?.stop(1500);if(owner&&!owner.isDestroyed())owner.destroy();server?.closeAllConnections?.();if(server)await new Promise(resolve=>server.close(resolve));registry.clear();fs.rmSync(root,{recursive:true,force:true});app.exit(code);}})();
