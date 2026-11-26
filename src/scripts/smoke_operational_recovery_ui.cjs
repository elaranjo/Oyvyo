/* Actual rendered React recovery component + production preload/profile IPC,
 * physical lease, chat/runtime, DOM/CDP and native SDK/Rust/SQLite restart.
 * Controlled component shell/initial registration/pages/models; no real-model,
 * full main-app UI integration or installed-package acceptance. */
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {buildSync}=require('esbuild');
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
let client,server,owner,privateOwner,manager,extensions,executions=0,assessments=0,mode='complete',bound=0;const requests=[];
let queryCount=0,catalogError=false,destinationReady=true,heldQuery,holdQuery=false,releaseModel,modelStarted=false,releaseError,errorModelStarted=false;
const waitFor=async check=>{const deadline=Date.now()+15000;while(Date.now()<deadline){if(await check())return;await new Promise(r=>setTimeout(r,20));}throw new Error('Rendered recovery condition timed out');};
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
 for(const task of ['saved-complete','saved-error','saved-input']){
  await client.startTask(task,'Read public receipt',false,profile.id,`old-${task}`,'direct_local_action',40,[],undefined,`window-${task}`,storage);
  await client.observeTask(task,{profileId:profile.id,tabId:`old-${task}`,generation:5,url:endpoint,title:'Public',pageText:'Public panel closed',fields:[],nodes:[{targetId:1,nodeId:'panel',role:'button',name:'Inspect public panel',isActionable:true,boundingBox:{x:1,y:1,width:80,height:20,centerX:41,centerY:11}}]});
  const proposal=await client.nextTaskAction(task,{profileId:profile.id,tabId:`old-${task}`},{provider:'ollama',model:'seed-fixture',endpoint});assert.equal(proposal.kind,'action');
  if(proposal.permission==='ask')await client.resolveTaskActionPermission(task,5,proposal.action.actionId,true);
  await client.writeTaskCheckpoint(task,storage,text=>({text:task==='saved-input'?'[redacted]':text,needs_user_input:task==='saved-input'}),{isCurrent:()=>true});budget[task]=read(task).payload.state.budget;assert.ok(budget[task].planning_used>0);
 }
 await client.stop(1500);client=await start();
 const uiRoot=path.join(root,'ui');fs.mkdirSync(uiRoot);
 buildSync({stdin:{contents:`import React,{useEffect,useState} from 'react';import{createRoot}from'react-dom/client';import{OperationalRecovery}from'./OperationalRecovery';import{I18nProvider}from'./i18n';
 function Harness(){const [state,setState]=useState({profileKey:new URLSearchParams(location.search).get('profileKey'),busy:false,locale:'pt-BR'});useEffect(()=>{window.renderRecovery=next=>setState(old=>({...old,...next}));return window.electronBrowser.onAgentStatus(data=>{if(typeof data.busy==='boolean')setState(old=>({...old,busy:data.busy}));});},[]);return <I18nProvider locale={state.locale}><div style={{width:480}}><main className='agent-scroll' style={{width:480,height:'100vh',padding:20,boxSizing:'border-box'}}><OperationalRecovery profileKey={state.profileKey} busy={state.busy}/></main></div></I18nProvider>};createRoot(document.getElementById('root')).render(<Harness/>);`,resolveDir:path.resolve('src/ui'),sourcefile:'operational-recovery-renderer.tsx',loader:'tsx'},bundle:true,platform:'browser',outfile:path.join(uiRoot,'bundle.js'),define:{'process.env.NODE_ENV':'"production"'}});
 fs.copyFileSync(path.resolve('dist/ui/bundle.css'),path.join(uiRoot,'style.css'));
 fs.writeFileSync(path.join(uiRoot,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; style-src \'self\' \'unsafe-inline\'; script-src \'self\'"><link rel="stylesheet" href="style.css"></head><body style="margin:0"><div id="root"></div><script src="bundle.js"></script></body></html>');
 const originalList=client.listOperationalRecovery.bind(client);client.listOperationalRecovery=async id=>{queryCount++;if(catalogError)throw new Error('Controlled catalog unavailability');const result=await originalList(id);if(holdQuery){holdQuery=false;await new Promise(r=>heldQuery=r);}return result;};
 owner=new BrowserWindow({show:false,width:1000,height:960,webPreferences:{partition:profile.partition,preload:path.resolve('dist/preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}});
 registry.bindWindow(owner,profile);assert.equal(registry.activateWindow(owner,profile),true);await owner.loadFile(path.join(uiRoot,'index.html'));await waitFor(async()=>await owner.webContents.executeJavaScript('typeof window.renderRecovery')==='function');
 tabs.registerTabsRuntime({getMainWindow:()=>owner,getWindowById:id=>id===`window-${owner.id}`?owner:null,getBrowserSession:p=>session.fromPartition(p),getBrowserManager:()=>manager,isBusy:()=>Boolean(extensions?.isBusy)});
 const id=tabs.createTab(endpoint+'/public',profile,{id:'recovery-tab',targetWindowId:`window-${owner.id}`,activation:'foreground'});tabs.switchToTab(id);const tab=tabs.getBrowserTabs().get(id);await ready(tab.view.webContents);tab.view.setBounds({x:520,y:124,width:460,height:780});
 manager=new BrowserManager();manager.setActiveTabProvider(target=>!target||target===id?{tabId:id,webContents:tab.view.webContents}:undefined);await manager.attachToTab(id);
 const perception=new VisualPerceptionLayer(manager),pageUnderstanding=new PageUnderstandingService(manager);
 const reasoning={pinActiveTask:()=>{},unpinActiveTask:()=>{},ensureReady:async()=>true,setChatOpen:()=>{},listModels:async()=>[],generate:async()=>({response:''}),chat:async({messages})=>{
  assessments++;const prompt=messages[0].content;if(!modelStarted&&mode==='complete'){modelStarted=true;await new Promise(r=>releaseModel=r);}
  if(mode==='error'){errorModelStarted=true;await new Promise(r=>releaseError=r);throw new Error('Controlled assessment failure');}
  if(prompt.includes('RECOVERY CURRENT IMPACT'))return {response:JSON.stringify({impact:'nonblocking',uncertainty:'Original before content unavailable; historical causality remains uncertain',evidence:['page_after']})};
  assert.ok(prompt.includes('TASK COMPLETION ASSESSMENT'));assert.ok(prompt.includes('historical_effect'));return {response:JSON.stringify({answer:(true)?{schema_version:1,text:('Current page contains the requested public receipt')}:null,status:'complete',completed:true,quote:'Public receipt is visible now',confidence:.99,evidence:['page_after'],explanation:'Current page contains the requested public receipt',next_requirement:null})};
 }};
 extensions={isBusy:false,embeddedModels:reasoning,browserManager:manager,pageUnderstanding,actionAgent:{visualPerception:perception,execute:async()=>{executions++;throw new Error('Historical action must never replay');},scheduleCursorDismissal:async()=>{}}};
 settingsCache.provider='embedded';registerChatRuntime({getExtensions:()=>extensions,getSidecar:()=>client,appendSessionLog:()=>{},operationalCheckpointsEnabled:true});
 const deps={tabs:tabs.getBrowserTabs,activeTab:w=>tabs.getActiveTabIdForWindow(w)??undefined,owner:t=>tabs.getWindowRefForTab(t)??null,registry,partitionOwned:(wc,p)=>wc.session===session.fromPartition(p),interactionSequence:t=>tabs.getTabInteractionSnapshot(t).sequence};
 registerOperationalRecoveryIpc(()=>client,(context,window,current)=>{if(!destinationReady)return null;const lease=claimRecoveryDestination(context,window,current,deps);try{return {...lease.target,origin:lease.origin};}finally{lease.release();}},async(context,entry,window,current)=>{const lease=claimRecoveryDestination(context,window,current,deps);try{const result=await handleOperationalChatRecovery(context,entry,lease);if(lease.signal.aborted)bound++;return result;}finally{lease.release();}});
 assert.equal(await owner.webContents.executeJavaScript('typeof window.electronBrowser.resumeOperationalRecoveryTask'),'function');
 const select=async task=>{const e=(await client.listOperationalRecovery(profile.id)).entries.find(e=>e.task_id===task);return {taskId:e.task_id,revision:e.revision,recordSha256:e.record_sha256};};
 const resume=reference=>owner.webContents.executeJavaScript(`window.electronBrowser.resumeOperationalRecoveryTask(${JSON.stringify(reference)})`);
 const profileKey=`${profile.id}:${profile.partition}`;
 const evaluate=expression=>owner.webContents.executeJavaScript(expression);
 const render=state=>evaluate(`window.renderRecovery(${JSON.stringify(state)})`);
 const disabled=task=>evaluate(`document.querySelector('[data-recovery-resume="${task}"]').disabled`);
 const buttons="[data-recovery-resume]",completeButton='[data-recovery-resume="saved-complete"]';
 const refresh=()=>evaluate("document.querySelector('[data-testid=operational-recovery] > button').click()");
 await render({profileKey});await waitFor(async()=>await evaluate(`document.querySelectorAll('${buttons}').length`)===3);
 await render({locale:'en'});await waitFor(async()=>await evaluate("document.body.innerText.includes('Saved tasks')"));await render({locale:'pt-BR'});await waitFor(async()=>await evaluate("document.body.innerText.includes('Tarefas salvas')"));
 assert.equal(assessments,0);assert.equal(requests.filter(r=>r.type==='agent_recovery_admit').length,0,'Rendering must never admit or replay a task');
 assert.equal(await disabled('saved-input'),true);
 assert.ok((await evaluate('document.body.innerText')).includes('reentrada segura ainda está indisponível'));
 await render({busy:true});await waitFor(async()=>await evaluate(`Array.from(document.querySelectorAll('${buttons}')).every(b=>b.disabled)`));
 await evaluate(`document.querySelector('${completeButton}').click()`);assert.equal(assessments,0);await render({busy:false});
 destinationReady=false;await refresh();await waitFor(async()=>await evaluate("document.body.innerText.includes('Abra uma aba de navegação normal')"));
 assert.equal(await evaluate(`Array.from(document.querySelectorAll('${buttons}')).every(b=>b.disabled)`),true);destinationReady=true;await refresh();await waitFor(async()=>!await evaluate(`document.querySelector('${completeButton}').disabled`));
 // UI failures stay visible; a failed read cannot be presented as an empty list.
 catalogError=true;await refresh();await waitFor(async()=>await evaluate("document.body.innerText.includes('Não foi possível carregar')"));assert.equal(await evaluate(`document.querySelectorAll('${buttons}').length`),0);catalogError=false;await refresh();await waitFor(async()=>await evaluate(`document.querySelectorAll('${buttons}').length`)===3);
 // Late old-profile response must not expose metadata in another renderer scope.
 holdQuery=true;await refresh();await waitFor(()=>Boolean(heldQuery));await render({profileKey:'other:persist:profile-other'});
 await waitFor(async()=>await evaluate(`document.querySelectorAll('${buttons}').length`)===0);heldQuery();heldQuery=undefined;await new Promise(r=>setTimeout(r,40));
 assert.equal(await evaluate(`document.querySelectorAll('${buttons}').length`),0);assert.ok(!(await evaluate('document.body.innerText')).includes('Read public receipt'));
 await render({profileKey});await waitFor(async()=>await evaluate(`document.querySelectorAll('${buttons}').length`)===3);
 const screenshot=process.env.OYVYO_RECOVERY_UI_SCREENSHOT;if(screenshot){await evaluate('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');fs.writeFileSync(screenshot,(await owner.webContents.capturePage()).toPNG());}
 const before=requests.length,ref=await select('saved-complete');await evaluate(`document.querySelector('${completeButton}').click()`);await waitFor(()=>modelStarted);
 assert.equal(await evaluate(`Array.from(document.querySelectorAll('${buttons}')).every(b=>b.disabled)`),true);await evaluate(`document.querySelector('${completeButton}').click()`);assert.equal(requests.slice(before).filter(r=>r.type==='agent_recovery_admit').length,1);
 releaseModel();await waitFor(()=>tab.messages.at(-1)?.success===true&&!extensions.isBusy);await waitFor(async()=>await evaluate("document.body.innerText.includes('isso não confirma a conclusão')"));
 await waitFor(async()=>await evaluate("document.body.innerText.includes('já está aberta nesta sessão')"));assert.equal(await disabled('saved-complete'),true);
 assert.ok(tab.messages.at(-1).text.includes('Public receipt is visible now'));assert.equal(executions,0);assert.equal(pageToolsDispatcher.isAgentControlActive(),false);assert.equal(bound,1);
 const row=read('saved-complete');assert.deepEqual(row.payload.state.budget,budget['saved-complete']);assert.equal(row.payload.state.disposition,'suspended');assert.equal((await client.getTaskState('saved-complete')).status,'Completed');
 const flow=requests.slice(before);assert.equal(flow.filter(r=>r.type==='agent_start'||r.type==='agent_resume'||r.type==='agent_next_action').length,0);assert.equal(flow.filter(r=>r.type==='agent_effect_assessment').length,1);assert.equal(flow.filter(r=>r.type==='agent_completion_assessment').length,1);
 assert.equal(flow.filter(r=>r.type==='agent_checkpoint'&&r.payload.checkpoint?.phase==='commit').length,1);assert.equal((await resume(ref)).success,false);
 mode='error';await waitFor(async()=>!await disabled('saved-error'));await evaluate(`document.querySelector('[data-recovery-resume="saved-error"]').click()`);await waitFor(()=>errorModelStarted);
 await render({profileKey:'other:persist:profile-other'});await waitFor(async()=>await evaluate("document.body.innerText.includes('Uma retomada ainda está em andamento')"));assert.equal(await evaluate(`document.querySelectorAll('${buttons}').length`),0);
 await render({profileKey});await waitFor(async()=>await evaluate(`document.querySelectorAll('${buttons}').length`)===3);assert.equal(await disabled('saved-error'),true);releaseError();await waitFor(async()=>!extensions.isBusy&&(await client.getTaskState('saved-error'))===null&&requests.some(r=>r.type==='operational_recovery_release'&&r.payload.task_id==='saved-error'));await waitFor(async()=>!await disabled('saved-error'));assert.equal(tab.messages.at(-1).success,undefined);assert.equal(executions,0);assert.equal(extensions.isBusy,false);
 const errorRow=read('saved-error');assert.deepEqual(errorRow.payload.state.budget,budget['saved-error']);assert.equal(await client.getTaskState('saved-error'),null);assert.equal((await client.listOperationalRecovery(profile.id)).entries.find(e=>e.task_id==='saved-error').active_owner,false);
 const queriesBeforePrivate=queryCount,privateContext={...profile,partition:'private:recovery-ui'};
 privateOwner=new BrowserWindow({show:false,width:500,height:800,webPreferences:{partition:privateContext.partition,preload:path.resolve('dist/preload.js'),sandbox:true,contextIsolation:true,nodeIntegration:false}});registry.bindWindow(privateOwner,privateContext);registry.activateWindow(privateOwner,privateContext);
 await privateOwner.loadFile(path.join(uiRoot,'index.html'),{query:{profileKey:`${privateContext.id}:${privateContext.partition}`}});await waitFor(async()=>await privateOwner.webContents.executeJavaScript('typeof window.renderRecovery')==='function');
 const privateCatalog=await privateOwner.webContents.executeJavaScript('window.electronBrowser.listOperationalRecoveryTasks()');assert.equal(privateCatalog.availability,'private_context');await privateOwner.webContents.executeJavaScript('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 assert.equal(await privateOwner.webContents.executeJavaScript('document.querySelectorAll("[data-testid=operational-recovery]").length'),0);assert.equal(queryCount,queriesBeforePrivate);privateOwner.destroy();
 await client.stop(1500);client=await start();const afterRestart=await client.listOperationalRecovery(profile.id);assert.ok(afterRestart.entries.some(e=>e.task_id==='saved-complete'));assert.ok(afterRestart.entries.some(e=>e.task_id==='saved-error'));
 console.log(JSON.stringify({passed:true,actualElectronPreloadProfileIpcChatRuntime:true,actualDomCdpAndPhysicalLease:true,realSdkRustSqliteRestart:true,nonzeroOriginalBudgetPreserved:true,sameTaskIdAndRevision:true,historicalEffectUncertain:true,noHistoricalReplay:true,noNewTaskOrOrdinaryResume:true,completeReceiptStillRecoverableUntilDeliveryConfirmation:true,assessmentFailureReleasesOriginalOwnerWithoutCancellingJournal:true,staleSelectionRefused:true,privateAndLifecycleFullMatrix:false,modelInference:false,renderedRecoveryUi:true,actualRecoveryReactComponent:true,englishAndPortugueseLabels:true,initialRenderDoesNotResume:true,missingInputDisabledWithReason:true,activeOwnerDisabledWithReason:true,busyAndNoDestinationDisableResume:true,catalogErrorShownNotEmpty:true,lateProfileResponseDiscarded:true,profileSwitchDuringResumeKeepsGenericPendingGuard:true,duplicateClickHasOneAdmission:true,privateUiNeverQueriesNormalJournal:true,requestSuccessDoesNotClaimCompletion:true,actualMainAppBootstrap:false,signedInstalledPackage:false,acceptance:'not-attested',assessments,candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(process.env.OYVYO_SIDECAR_PATH)).digest('hex')}));
 }catch(error){code=1;console.error(error);}finally{await manager?.disconnect();await client?.stop(1500);if(privateOwner&&!privateOwner.isDestroyed())privateOwner.destroy();if(owner&&!owner.isDestroyed())owner.destroy();server?.closeAllConnections?.();if(server)await new Promise(resolve=>server.close(resolve));registry.clear();fs.rmSync(root,{recursive:true,force:true});app.exit(code);}})();
