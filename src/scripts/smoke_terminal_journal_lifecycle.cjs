// Actual Electron/worker/profile/private-session lifecycle; receipts and teardown callback are controlled fixtures.
const {app,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {Worker}=require('node:worker_threads');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-journal-lifecycle-'));
app.setPath('userData',path.join(root,'electron'));app.commandLine.appendSwitch('disable-gpu');app.on('window-all-closed',()=>{});
app.whenReady().then(async()=>{
 const {AsyncTerminalTaskJournal}=require('../../dist/main/async_terminal_task_journal');
 const {TerminalTaskJournal}=require('../../dist/main/terminal_task_journal');
 const {ProfileRegistry,ProfileStorageFactory,initializeBrowserProfilesDefaultSettings}=require('../../dist/profiles');
 const {PrivateWindowCoordinator}=require('../../dist/security/private_window/private_window_coordinator');
 const {AgentShutdownBarrier}=require('../../dist/main/agent_shutdown_barrier');
 const {ShutdownCoordinator}=require('../../dist/main/shutdown_coordinator');
 const {browserToolCommandDigest}=require('../../dist/tools/browser_task_contracts');
 const {terminalWindowCloseDigest}=require('../../dist/tools/terminal_window_close');
 const registry=new ProfileRegistry({storageDir:path.join(root,'registry')});await registry.initialize('Default');
 const directory=path.join(root,'profiles');fs.mkdirSync(directory);
 const storage=new ProfileStorageFactory({baseDir:directory}),journal=new AsyncTerminalTaskJournal(directory),services=[journal];
 function fixture(context,task='task-one'){
  const scope={task_id:task,profile_id:context.id,window_id:'window-one',tab_id:'tab-one',objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
  const command=browserToolCommandDigest({tool:'tab_close',tab_id:scope.tab_id});
  const prepared={schema_version:1,scope,action_id:'action-one',command_sha256:command,evidence_sha256:terminalWindowCloseDigest({schema_version:1,before:scope,action_id:'action-one',command_sha256:command,state:{kind:'window_close_prepared',tab_ids:[scope.tab_id],active_tab_id:scope.tab_id}}),stage:'prepared',closed:false,state:{task_id:task,status:'Executing',step_count:1,active_url:'https://private.invalid/RAW_SECRET',last_action:null,error_message:null}};
  const result={schemaVersion:1,scope,actionId:'action-one',commandSha256:command,evidenceSha256:'b'.repeat(64),closed:true,operationalStatus:'succeeded',effect:'confirmed',impact:'nonblocking',goal:'complete',taskStatus:'Completed',stepCount:1};
  return{prepared,result};
 }
 try{
  let deletionCalls=0;
  const settings=initializeBrowserProfilesDefaultSettings(registry,storage,{beforeProfileStorageRemoval:async context=>{
   deletionCalls++;assert.equal(context.status,'pending-deletion');assert(fs.existsSync(storage.getProfileDirectory(context.id)));await journal.retireProfile(context);
  }});
  const profile=registry.createProfile('Delete owner'),first=fixture(profile);await journal.prepare(profile,first.prepared);
  const lateWrite=journal.prepare(profile,fixture(profile,'late-task').prepared).catch(error=>error);
  const deletion=await settings.deleteProfile(profile.id);assert(deletion.success);assert.equal(deletionCalls,1);assert.equal(registry.getProfile(profile.id).status,'deleted');assert(!fs.existsSync(storage.getProfileDirectory(profile.id)));
  assert((await lateWrite) instanceof Error);await assert.rejects(journal.prepare(profile,first.prepared));assert(!fs.existsSync(storage.getProfileDirectory(profile.id)));
  const privateCoordinator=new PrivateWindowCoordinator(),normalContext=registry.getDefaultProfileContext();
  const partition=privateCoordinator.getOrCreatePrivatePartition(normalContext.id),privateContext={...normalContext,partition};
  const browserSession=session.fromPartition(partition);let unregistered=false,releaseEntered=false;
  privateCoordinator.setSessionRegistry(value=>value===partition?browserSession:undefined,()=>{unregistered=true;});
  privateCoordinator.setPrivateTabsCleanupHandler(async()=>true);
  privateCoordinator.setBeforeSessionReleaseHandler(async(profileId,value)=>{assert.equal(profileId,normalContext.id);assert.equal(value,partition);releaseEntered=true;await journal.releasePrivatePartition(privateContext);});
  await browserSession.cookies.set({url:'https://private.invalid',name:'fixture',value:'RAW_SECRET'});
  const privateReceipt=fixture(privateContext);await journal.prepare(privateContext,privateReceipt.prepared);
  const cleanup=privateCoordinator.teardownPrivateSession(normalContext.id);
  await new Promise(resolve=>setImmediate(resolve));assert(releaseEntered);assert(!unregistered);assert.equal((await browserSession.cookies.get({url:'https://private.invalid'})).length,1);
  await journal.finalize(privateContext,privateReceipt.result);assert(!unregistered);
  journal.forgetPrivateRecord(privateContext,{scope:privateReceipt.result.scope,actionId:privateReceipt.result.actionId,commandSha256:privateReceipt.result.commandSha256});
  await cleanup;assert(unregistered);assert.equal(privateCoordinator.getCurrentPartition(normalContext.id),null);assert.equal((await browserSession.cookies.get({url:'https://private.invalid'})).length,0);
  assert(!fs.existsSync(path.join(directory,normalContext.id,'agent-terminal-journal.json')));
  const shutdownProfile=registry.createProfile('Shutdown owner'),shutdownReceipt=fixture(shutdownProfile);await journal.prepare(shutdownProfile,shutdownReceipt.prepared);await journal.finalize(shutdownProfile,shutdownReceipt.result);
  const barrier=new AgentShutdownBarrier(),shutdown=new ShutdownCoordinator();let cancellationCalls=0,teardownCalls=0;
  let lease=barrier.track(()=>{cancellationCalls++;lease();});assert(lease);
  const teardown=()=>barrier.runAfterDrain(()=>journal.runAfterDrain(async()=>{teardownCalls++;assert.equal(new TerminalTaskJournal(directory).list(shutdownProfile).records[0].stage,'reconciled');await journal.close();}));
  const a=shutdown.run(teardown),b=shutdown.run(teardown);assert.equal(a,b);await Promise.all([a,b]);assert(shutdown.completed);assert.equal(cancellationCalls,1);assert.equal(teardownCalls,1);
  const delayedRoot=path.join(root,'delayed');fs.mkdirSync(delayedRoot);const workerFile=path.resolve('dist/main/terminal_task_journal_worker.js');
  const delayed=new AsyncTerminalTaskJournal(delayedRoot,{createWorker:(file,options)=>new Worker(`const fs=require('node:fs');const original=fs.fsyncSync;fs.fsyncSync=function(fd){Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,40);return original(fd)};require(${JSON.stringify(workerFile)});`,{...options,eval:true})});services.push(delayed);
  const writing=delayed.prepare(normalContext,fixture(normalContext).prepared),retryCoordinator=new ShutdownCoordinator();let retryTeardownCalls=0;
  await assert.rejects(retryCoordinator.run(()=>delayed.runAfterDrain(async()=>{retryTeardownCalls++;},10)));assert(!retryCoordinator.completed);assert.equal(retryTeardownCalls,0);
  await writing;assert.equal(retryTeardownCalls,0);await retryCoordinator.run(()=>delayed.runAfterDrain(async()=>{retryTeardownCalls++;await delayed.close();}));assert(retryCoordinator.completed);assert.equal(retryTeardownCalls,1);
  const report={passed:true,actualElectronWorker:true,actualProfileRegistryStorageAndSettingsService:true,profileDirectoryRemovedOnlyAfterWriterDrain:true,lateProfileWriteRevoked:true,actualChromiumPrivateSession:true,privateCookieRetainedUntilTaskCleanupThenCleared:true,privateJournalNoDisk:true,actualShutdownAndAgentBarrierClasses:true,boundedWriterDrainVetoAndExplicitRetry:true,fixtureReceipts:true,fixtureTeardownCallback:true,fixturePrivateTabsAlreadyClosed:true,mainBootstrapExercised:false,appShutdownFunctionExercised:false,chatOrRealModelExercised:false,renderedUiVerified:false,defaultTerminalFinalizerStillAbsent:true,acceptance:'not-attested',platform:process.platform,arch:process.arch};
  if(process.env.OYVYO_TERMINAL_LIFECYCLE_REPORT)fs.writeFileSync(process.env.OYVYO_TERMINAL_LIFECYCLE_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
 }finally{await Promise.allSettled(services.map(service=>service.close()));}
}).then(()=>{app.quit();fs.rmSync(root,{recursive:true,force:true});},error=>{console.error(error);app.exit(1);});
