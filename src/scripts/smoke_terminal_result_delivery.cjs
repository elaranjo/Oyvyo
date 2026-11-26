// Renderer component + real sandboxed preload/IPC/worker. Synthetic accepted receipts; no model/task replay.
const {app,BrowserWindow,session,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {buildSync}=require('esbuild');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-terminal-delivery-'));
app.setPath('userData',path.join(root,'electron'));app.commandLine.appendSwitch('disable-gpu');app.on('window-all-closed',()=>{});
const windows=[];let journal,inbox,continuations;
const waitFor=async(check)=>{const deadline=Date.now()+10000;while(Date.now()<deadline){if(await check())return;await new Promise(resolve=>setTimeout(resolve,20));}throw new Error('Delivery fixture condition timed out');};
app.whenReady().then(async()=>{
 const {AsyncTerminalTaskJournal}=require('../../dist/main/async_terminal_task_journal');
 const {TerminalResultInbox}=require('../../dist/main/terminal_result_inbox');
 const {TerminalContinuationStore}=require('../../dist/main/terminal_continuation_store');
 const {terminalJournalResultId}=require('../../dist/main/terminal_task_journal');
 const {registerTerminalResultIpc}=require('../../dist/main/terminal_result_ipc');
 const {ProfileRegistry}=require('../../dist/profiles/profile_registry');
 const {windowContextRegistry}=require('../../dist/profiles/window_context_registry');
 const {PrivateWindowCoordinator}=require('../../dist/security/private_window/private_window_coordinator');
 const {browserToolCommandDigest}=require('../../dist/tools/browser_task_contracts');
 const {terminalWindowCloseDigest}=require('../../dist/tools/terminal_window_close');
 const registry=new ProfileRegistry({storageDir:path.join(root,'registry')});await registry.initialize('Default');const context=registry.getDefaultProfileContext(),foreign=registry.createProfile('Other profile');
 const journalRoot=path.join(root,'profiles');fs.mkdirSync(journalRoot);journal=new AsyncTerminalTaskJournal(journalRoot);
 const privateCoordinator=new PrivateWindowCoordinator();privateCoordinator.setSessionRegistry(partition=>session.fromPartition(partition));privateCoordinator.setPrivateTabsCleanupHandler(async()=>true);
 const isCurrent=current=>registry.getProfile(current.id)?.status==='active'&&(current.partition.startsWith('private:')?privateCoordinator.getProfileIdForPartition(current.partition)===current.id:registry.getProfileContext(current.id)?.partition===current.partition);
 const notify=current=>{for(const win of windows){if(win.isDestroyed())continue;const owner=windowContextRegistry.getContextForWindow(win);if(owner?.id===current.id&&owner.partition===current.partition)win.webContents.send('agent-terminal-results-changed');}};
 inbox=new TerminalResultInbox(journal,isCurrent,notify);continuations=new TerminalContinuationStore(isCurrent,notify);let continuationCalls=0;
 registerTerminalResultIpc(inbox,{continuations,continueTask:async(current,reference,owner,callerCurrent)=>{
  assert.equal(callerCurrent(),true);assert.equal(windowContextRegistry.getContextForWindow(owner).id,current.id);assert.equal(owner.webContents.isDestroyed(),false);
  const lease=continuations.claim(current,reference);assert.equal(lease.current(),true);lease.adopt();lease.release();continuationCalls++;return{success:true};
 }});
 privateCoordinator.setBeforeSessionReleaseHandler(async(id,partition)=>{const current={...context,id,partition};await journal.releasePrivatePartition(current);inbox.discardPrivate(current);continuations.discardPrivate(current);});
 function fixture(current,task,goal='complete'){
  const scope={task_id:task,profile_id:current.id,window_id:'window-original',tab_id:'tab-original',objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)},command=browserToolCommandDigest({tool:'tab_close',tab_id:'tab-original'});
  const prepared={schema_version:1,scope,action_id:'action-one',command_sha256:command,evidence_sha256:terminalWindowCloseDigest({schema_version:1,before:scope,action_id:'action-one',command_sha256:command,state:{kind:'window_close_prepared',tab_ids:['tab-original'],active_tab_id:'tab-original'}}),stage:'prepared',closed:false,state:{task_id:task,status:'Executing',step_count:1,active_url:'https://private.invalid/RAW_PRIVATE_VALUE',last_action:null,error_message:null}};
  const result={schemaVersion:1,scope,actionId:'action-one',commandSha256:command,evidenceSha256:'b'.repeat(64),closed:true,operationalStatus:'succeeded',effect:'confirmed',impact:'nonblocking',goal,taskStatus:goal==='complete'?'Completed':'Suspended',stepCount:1};return{prepared,result};
 }
 const uiRoot=path.join(root,'ui');fs.mkdirSync(uiRoot);
 buildSync({stdin:{contents:"import React from 'react';import{createRoot}from'react-dom/client';import{TerminalResults}from'./TerminalResults';import{I18nProvider}from'./i18n';const profileKey=new URLSearchParams(location.search).get('profileKey');createRoot(document.getElementById('root')).render(<I18nProvider locale='pt-BR'><TerminalResults profileKey={profileKey}/></I18nProvider>);",resolveDir:path.resolve('src/ui'),sourcefile:'terminal-result-renderer.tsx',loader:'tsx'},bundle:true,platform:'browser',outfile:path.join(uiRoot,'bundle.js'),define:{'process.env.NODE_ENV':'"production"'}});
 fs.copyFileSync(path.resolve('dist/ui/bundle.css'),path.join(uiRoot,'style.css'));
 fs.writeFileSync(path.join(uiRoot,'index.html'),'<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'self\'; style-src \'self\' \'unsafe-inline\'; script-src \'self\'"><link rel="stylesheet" href="style.css"></head><body style="margin:0;padding:24px;width:100%;box-sizing:border-box"><div id="root" style="width:100%;height:auto"></div><script src="bundle.js"></script></body></html>');
 async function open(current,privateWindow=false){
  const win=privateWindow?privateCoordinator.createPrivateWindow(path.resolve('dist/preload.js'),current.id):new BrowserWindow({show:false,width:520,height:900,webPreferences:{preload:path.resolve('dist/preload.js'),partition:current.partition,sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false}});
  win.hide();windows.push(win);windowContextRegistry.bindWindow(win,current);windowContextRegistry.activateWindow(win,current);win.once('closed',()=>windowContextRegistry.unbindWindow(win));
  await win.loadFile(path.join(uiRoot,'index.html'),{query:{profileKey:`${current.id}:${current.partition}`}});
  assert(await win.webContents.executeJavaScript("typeof window.electronBrowser.createTab==='function'&&typeof window.electronBrowser.getTerminalTaskResults==='function'&&typeof window.electronBrowser.continueTerminalTaskResult==='function'"));
  return win;
 }
 const complete=fixture(context,'complete-task'),pending=fixture(context,'pending-task','pending');
 for(const f of [complete,pending]){await journal.prepare(context,f.prepared);await journal.finalize(context,f.result);await inbox.publish(context,f.result,new AbortController().signal);}
 continuations.capture(context,pending.result,{schemaVersion:1,taskId:pending.result.scope.task_id,objectiveRevision:1,objective:'SANITIZED_SESSION_GOAL_MUST_STAY_HOST_ONLY',strategy:'Observe a fresh permitted source'},new AbortController().signal);
 let owner=await open(context);await waitFor(async()=>await owner.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-result-id]').length")===2);
 assert(!(await owner.webContents.executeJavaScript('document.body.innerText')).match(/RAW_PRIVATE_VALUE|private\.invalid|window-original|complete-task|SANITIZED_SESSION_GOAL_MUST_STAY_HOST_ONLY/));
 const completeId=(await journal.list(context)).records.find(row=>row.result.goal==='complete').id;
 const screenshotPath=process.env.OYVYO_TERMINAL_DELIVERY_SCREENSHOT;if(screenshotPath){await owner.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))');fs.writeFileSync(screenshotPath,(await owner.webContents.capturePage()).toPNG());}
 await owner.webContents.executeJavaScript(`document.querySelector('[data-terminal-result-id="${completeId}"] button').click()`);
 await waitFor(async()=>await owner.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-result-id]').length")===1);
 const records=(await journal.list(context)).records;assert(records.find(row=>row.id===completeId).acknowledgedAtMs!==null);assert.equal(records.find(row=>row.result.goal==='pending').result.taskStatus,'Suspended');
 const reloaded=new Promise(resolve=>owner.webContents.once('did-finish-load',resolve));owner.reload();await reloaded;await waitFor(async()=>await owner.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-result-id]').length")===1);
 owner.destroy();owner=await open(context);await waitFor(async()=>await owner.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-result-id]').length")===1);
 const foreignWindow=await open(foreign);const foreignResults=await foreignWindow.webContents.executeJavaScript('window.electronBrowser.getTerminalTaskResults()');assert.equal(foreignResults.items.length,0);
 const foreignAck=await foreignWindow.webContents.executeJavaScript(`window.electronBrowser.acknowledgeTerminalTaskResult(${JSON.stringify({id:completeId,evidenceSha256:complete.result.evidenceSha256})})`);assert.equal(foreignAck.success,false);
 const pendingReference={id:terminalJournalResultId(pending.result),evidenceSha256:pending.result.evidenceSha256};
 assert.equal((await foreignWindow.webContents.executeJavaScript(`window.electronBrowser.continueTerminalTaskResult(${JSON.stringify(pendingReference)})`)).success,false);assert.equal(continuationCalls,0);
 await waitFor(async()=>await owner.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-continue]').length")===1);
 await owner.webContents.executeJavaScript(`document.querySelector('[data-terminal-result-id="${pendingReference.id}"] button').click()`);
 await waitFor(async()=>await owner.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-result-id]').length")===0);
 assert.equal(await owner.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-continue]').length"),1);
 await owner.webContents.executeJavaScript("document.querySelector('[data-terminal-continue]').click()");
 await waitFor(async()=>continuationCalls===1&&await owner.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-continue]').length")===0);
 assert.equal((await owner.webContents.executeJavaScript(`window.electronBrowser.continueTerminalTaskResult(${JSON.stringify(pendingReference)})`)).success,false);assert.equal(continuationCalls,1);
 assert.equal((await journal.list(context)).records.find(row=>row.id===pendingReference.id).result.taskStatus,'Suspended');
 const normalFile=path.join(journalRoot,context.id,'agent-terminal-journal.json'),beforePrivate=fs.readFileSync(normalFile,'utf8');
 const privateContext={...context,partition:privateCoordinator.getOrCreatePrivatePartition(context.id)},privateReceipt=fixture(privateContext,'private-result','uncertain');
 await journal.prepare(privateContext,privateReceipt.prepared);await journal.finalize(privateContext,privateReceipt.result);await inbox.publish(privateContext,privateReceipt.result,new AbortController().signal);
 continuations.capture(privateContext,privateReceipt.result,{schemaVersion:1,taskId:privateReceipt.result.scope.task_id,objectiveRevision:1,objective:'Private session task',strategy:'Observe a fresh permitted source'},new AbortController().signal);
 journal.forgetPrivateRecord(privateContext,{scope:privateReceipt.result.scope,actionId:privateReceipt.result.actionId,commandSha256:privateReceipt.result.commandSha256});
 const privateWindow=await open(privateContext,true);await waitFor(async()=>await privateWindow.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-result-id]').length")===1);
 assert.equal((await owner.webContents.executeJavaScript('window.electronBrowser.getTerminalTaskResults()')).items.length,0);
 await privateWindow.webContents.executeJavaScript("document.querySelector('[data-terminal-result-id] button').click()");await waitFor(async()=>await privateWindow.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-result-id]').length")===0);
 assert.equal(await privateWindow.webContents.executeJavaScript("document.querySelectorAll('[data-terminal-continue]').length"),1);assert.equal(fs.readFileSync(normalFile,'utf8'),beforePrivate);privateWindow.close();await waitFor(()=>privateCoordinator.getCurrentPartition(context.id)===null);
 const nextPrivate={...context,partition:privateCoordinator.getOrCreatePrivatePartition(context.id)},freshPrivate=await open(nextPrivate,true);assert.equal((await freshPrivate.webContents.executeJavaScript('window.electronBrowser.getTerminalTaskResults()')).items.length,0);freshPrivate.close();await waitFor(()=>privateCoordinator.getCurrentPartition(context.id)===null);
 const disk=JSON.parse(execFileSync(process.execPath,['-e',"const{TerminalTaskJournal}=require(process.argv[1]);const rows=new TerminalTaskJournal(process.argv[2]).list(JSON.parse(process.argv[3])).records;console.log(JSON.stringify({acknowledged:rows.filter(row=>row.acknowledgedAtMs!==null).length,unread:rows.filter(row=>row.result&&row.acknowledgedAtMs===null).length}));",path.resolve('dist/main/terminal_task_journal.js'),journalRoot,JSON.stringify(context)],{encoding:'utf8',env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},timeout:5000}));assert.deepEqual(disk,{acknowledged:2,unread:0});
 const report={passed:true,actualElectronWorkerAndProfileRegistry:true,actualSandboxedPreload:true,createTabBridgePresent:true,actualScopedIpc:true,actualReactComponentRendered:true,normalExplicitReadPersisted:true,pendingGoalNotCompletedByReading:true,rendererReloadAndNewWindowRetainUnread:true,separateProcessReadsAcknowledgements:true,crossProfileReadAndAckBlocked:true,privateMemoryInboxSurvivesTaskCleanup:true,privateAckDoesNotWriteNormalFile:true,newPrivateSessionHasNoPriorResults:true,rawScopeAndContentAbsentFromUi:true,fixtureAcceptedReceipts:true,fixtureRendererShell:true,realMainAppBootstrapExercised:false,fullChatTerminalDeliveryEnabled:false,continuationExercised:false,continuationIpcAndUiExercised:true,fixtureContinuationCallback:true,actualTaskContinuation:false,contextTextStayedHostOnly:true,readingDoesNotRemoveContinuation:true,privateContextDiscardedAtSessionEnd:true,consumedContinuationNoReplay:true,realModelQualityAttested:false,platform:process.platform,arch:process.arch,acceptance:'not-attested'};
 if(process.env.OYVYO_TERMINAL_DELIVERY_REPORT)fs.writeFileSync(process.env.OYVYO_TERMINAL_DELIVERY_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}).then(async()=>{for(const win of windows)if(!win.isDestroyed())win.destroy();await journal?.close();inbox?.close();continuations?.close();ipcMain.removeHandler('agent-terminal-results-list');ipcMain.removeHandler('agent-terminal-result-acknowledge');ipcMain.removeHandler('agent-terminal-result-continue');app.quit();fs.rmSync(root,{recursive:true,force:true});},async error=>{console.error(error);for(const win of windows)if(!win.isDestroyed())win.destroy();await journal?.close().catch(()=>{});app.exit(1);});
