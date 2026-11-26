const { app } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');
const { Worker } = require('node:worker_threads');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-terminal-worker-smoke-'));
app.setPath('userData',path.join(root,'electron'));
app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async()=>{
 const {AsyncTerminalTaskJournal}=require('../../dist/main/async_terminal_task_journal');
 const {TerminalTaskJournal}=require('../../dist/main/terminal_task_journal');
 const {browserToolCommandDigest}=require('../../dist/tools/browser_task_contracts');
 const {terminalWindowCloseDigest}=require('../../dist/tools/terminal_window_close');
 const directory=path.join(root,'profiles');fs.mkdirSync(directory);
 const context={id:'profile-one',name:'RAW_PROFILE_NAME',partition:'persist:profile-one',isDefault:true,status:'active'};
 const scope={task_id:'task-one',profile_id:context.id,window_id:'window-one',tab_id:'tab-one',objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)};
 const command=browserToolCommandDigest({tool:'tab_close',tab_id:scope.tab_id});
 const receipt={schema_version:1,scope,action_id:'action-one',command_sha256:command,evidence_sha256:terminalWindowCloseDigest({schema_version:1,before:scope,action_id:'action-one',command_sha256:command,state:{kind:'window_close_prepared',tab_ids:[scope.tab_id],active_tab_id:scope.tab_id}}),stage:'prepared',closed:false,state:{task_id:scope.task_id,status:'Executing',step_count:1,active_url:'https://secret.test/RAW_SECRET',last_action:null,error_message:null}};
 const result={schemaVersion:1,scope,actionId:'action-one',commandSha256:command,evidenceSha256:'b'.repeat(64),closed:true,operationalStatus:'succeeded',effect:'confirmed',impact:'nonblocking',goal:'complete',taskStatus:'Completed',stepCount:1};
 const journals=[];
 try{
  // Default compiled entry path, using Electron's actual worker runtime.
  const journal=new AsyncTerminalTaskJournal(directory);journals.push(journal);
  const prep=journal.prepare(context,receipt),finish=journal.finalize(context,result);await Promise.all([prep,finish]);
  assert.equal(new TerminalTaskJournal(directory).list(context).records[0].stage,'reconciled');
  assert(!fs.readFileSync(path.join(directory,context.id,'agent-terminal-journal.json'),'utf8').match(/RAW_SECRET|RAW_PROFILE_NAME|secret\.test/));
  const privateDirectory=path.join(root,'not-created'),privateJournal=new AsyncTerminalTaskJournal(privateDirectory,{createWorker:()=>{throw Error('Private worker started');}});journals.push(privateJournal);
  const privateContext={...context,partition:'private:one'};
  await privateJournal.prepare(privateContext,receipt);await privateJournal.finalize(privateContext,result);
  assert.equal((await privateJournal.list(privateContext)).records.length,1);assert(!fs.existsSync(privateDirectory));
  privateJournal.forgetPrivateRecord(privateContext,{scope,actionId:result.actionId,commandSha256:command});assert.equal((await privateJournal.list(privateContext)).records.length,0);
  const workerFile=path.resolve('dist/main/terminal_task_journal_worker.js');
  const delayed=new AsyncTerminalTaskJournal(directory,{createWorker:(file,options)=>new Worker(`const fs=require('node:fs');const original=fs.fsyncSync;fs.fsyncSync=function(fd){Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,40);return original(fd)};require(${JSON.stringify(workerFile)});`,{...options,eval:true})});journals.push(delayed);
  // A valid separate profile, after recreating the correlated preparation digest.
  const nextScope={...scope,profile_id:'profile-two'},nextReceipt={...receipt,scope:nextScope,evidence_sha256:terminalWindowCloseDigest({schema_version:1,before:nextScope,action_id:receipt.action_id,command_sha256:command,state:{kind:'window_close_prepared',tab_ids:[scope.tab_id],active_tab_id:scope.tab_id}})};
  let ticks=0;const responsive=setInterval(()=>ticks++,5);
  try{await delayed.prepare({...context,id:'profile-two',partition:'persist:profile-two'},nextReceipt);}finally{clearInterval(responsive);}
  assert(ticks>5);
  const retire=delayed.retireProfile({...context,id:'profile-two',partition:'persist:profile-two',status:'pending-deletion'});
  await assert.rejects(delayed.prepare({...context,id:'profile-two',partition:'persist:profile-two'},nextReceipt));await retire;
  assert.equal(new TerminalTaskJournal(directory).list({...context,id:'profile-two',partition:'persist:profile-two'}).records.length,0);
  await journal.close();await assert.rejects(journal.prepare(context,receipt));
  const report={passed:true,actualElectronWorker:true,compiledDefaultWorkerEntry:true,normalDurableFifo:true,privateNeverStartsWorkerOrCreatesDirectory:true,metadataOnly:true,mainEventLoopResponsiveUnderInjectedWorkerFsyncDelay:true,ticks,profileRetirementBarrier:true,noReplay:true,productionLifecycleInstalled:false,chatRuntimeExercised:false,appShutdownExercised:false,realDiskLatencyOrPerformanceAttested:false,platform:process.platform,arch:process.arch,acceptance:'not-attested'};
  if(process.env.OYVYO_TERMINAL_WORKER_REPORT)fs.writeFileSync(process.env.OYVYO_TERMINAL_WORKER_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
 }finally{await Promise.allSettled(journals.map(journal=>journal.close()));}
}).then(()=>{app.quit();fs.rmSync(root,{recursive:true,force:true});},error=>{console.error(error);app.exit(1);});
