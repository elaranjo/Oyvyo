/* Real checkout Electron main/bootstrap/React/preload/scoped result IPC and manual last-window
 * shutdown. No terminal agent action, model inference, OS dialog or packaged-app claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const CDP=require('chrome-remote-interface');
const electron=require('electron');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-main-terminal-lifecycle-'));
let child,connection;const logs=[];let sidecarPid;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(check,timeout=30000){const until=Date.now()+timeout;let last;while(Date.now()<until){try{const value=await check();if(value)return value;}catch(error){last=error;}if(child&&child.exitCode!==null)throw new Error(`Main process exited before observation: ${child.exitCode}`);await delay(100);}throw new Error(`Lifecycle condition timed out: ${last?.message??'not ready'}`);}
async function evaluate(expression){const value=await connection.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});if(value.exceptionDetails)throw new Error(value.exceptionDetails.text);return value.result.value;}
function processRows(){return execFileSync('ps',['-axo','pid=,ppid=,command='],{encoding:'utf8'}).trim().split('\n').map(line=>{const match=line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);return match?{pid:Number(match[1]),parent:Number(match[2]),command:match[3]}:null;}).filter(Boolean);}
(async()=>{try{
 assert.notEqual(process.platform,'win32','This probe currently records native Unix process ownership; use the Windows runner for Windows acceptance.');
 const listener=net.createServer();await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
 const env={...process.env,OYVYO_AGENT_BIN:path.resolve('target/release/oyvyo-agent'),OYVYO_LLAMA_SERVER:path.resolve('build-resources/llama-runtime/llama-server'),OYVYO_BROWSER_SMOKE_DIAGNOSTICS:'1',
  HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',ALL_PROXY:'http://127.0.0.1:1'};
 delete env.ELECTRON_RUN_AS_NODE;delete env.NODE_OPTIONS;
 child=spawn(electron,[path.resolve('dist/electron-main.js'),`--user-data-dir=${path.join(root,'user-data')}`,`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--no-first-run','--no-default-browser-check'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',chunk=>logs.push(String(chunk)));child.stderr.on('data',chunk=>logs.push(String(chunk)));
 const target=await waitFor(async()=>{const targets=await CDP.List({host:'127.0.0.1',port});return targets.find(target=>target.type==='page'&&/index\.html/.test(target.url));});
 connection=await CDP({host:'127.0.0.1',port,target});
 const surface=await waitFor(async()=>{const value=await evaluate(`(()=>{const tabs=document.querySelector('.tabs-list'),bounds=tabs?.getBoundingClientRect();return{bridge:typeof window.electronBrowser?.createTab==='function',resultList:typeof window.electronBrowser?.getTerminalTaskResults==='function',resultContinue:typeof window.electronBrowser?.continueTerminalTaskResult==='function',visible:!!bounds&&bounds.width>0&&bounds.height>0,tabs:document.querySelectorAll('.tab-item').length}})()`);return value.bridge&&value.resultList&&value.resultContinue&&value.visible&&value.tabs>0?value:null;});
 const status=await waitFor(async()=>{const value=await evaluate('window.electronBrowser.getRustSidecarStatus()');return value.state==='ready'?value:null;});assert.ok(status.capabilities.includes('agent.terminal-task-continuation.v1'));
 const results=await evaluate('window.electronBrowser.getTerminalTaskResults()');assert.equal(results.success,true);assert.deepEqual(results.items,[]);assert.deepEqual(results.continuations,[]);
 const denied=await evaluate(`window.electronBrowser.continueTerminalTaskResult({id:'${'a'.repeat(64)}',evidenceSha256:'${'b'.repeat(64)}',tabId:'injected'})`);assert.equal(denied.success,false);
 // A synthetic accepted receipt tests recovery/readback only, never restoration of a Rust AgentTask.
 const {TerminalTaskJournal,terminalJournalResultId}=require('../../dist/main/terminal_task_journal');
 const {browserToolCommandDigest}=require('../../dist/tools/browser_task_contracts'),{terminalWindowCloseDigest}=require('../../dist/tools/terminal_window_close');
 const context={id:results.profileId,partition:results.partition,status:'active',name:'',isDefault:true},profileRoot=path.join(root,'user-data','profiles');
 assert.ok(fs.existsSync(path.join(profileRoot,context.id)));
 const backend=new TerminalTaskJournal(profileRoot),scope={task_id:'main-historical-fixture',profile_id:context.id,window_id:'historical-window',tab_id:'historical-tab',objective_revision:1,generation:1,observation_fingerprint:'a'.repeat(64)},command=browserToolCommandDigest({tool:'tab_close',tab_id:scope.tab_id});
 backend.prepare(context,{schema_version:1,scope,action_id:'historical-action',command_sha256:command,evidence_sha256:terminalWindowCloseDigest({schema_version:1,before:scope,action_id:'historical-action',command_sha256:command,state:{kind:'window_close_prepared',tab_ids:[scope.tab_id],active_tab_id:scope.tab_id}}),stage:'prepared',closed:false,state:{task_id:scope.task_id,status:'Executing',step_count:1,active_url:'',last_action:null,error_message:null}});
 const receipt={schemaVersion:1,scope,actionId:'historical-action',commandSha256:command,evidenceSha256:'b'.repeat(64),closed:true,operationalStatus:'succeeded',effect:'confirmed',impact:'nonblocking',goal:'pending',taskStatus:'Suspended',stepCount:1};backend.finalize(context,receipt);const resultId=terminalJournalResultId(receipt);
 const recovered=await evaluate('window.electronBrowser.getTerminalTaskResults()');assert.equal(recovered.items.length,1);assert.equal(recovered.items[0].id,resultId);assert.deepEqual(recovered.continuations,[]);
 await evaluate(`document.querySelector('button[title="Alternar Painel do Agente Oyvyo"]').click()`);
 await waitFor(()=>evaluate(`(()=>{const card=document.querySelector('[data-terminal-result-id="${resultId}"]');const bounds=card?.getBoundingClientRect();return !!bounds&&bounds.width>0&&bounds.height>0})()`));
 if(process.env.OYVYO_TERMINAL_MAIN_SCREENSHOT){const image=await connection.Page.captureScreenshot({format:'png'});fs.writeFileSync(process.env.OYVYO_TERMINAL_MAIN_SCREENSHOT,Buffer.from(image.data,'base64'));}
 await evaluate(`document.querySelector('[data-terminal-result-id="${resultId}"] button').click()`);
 await waitFor(async()=>{const rows=await evaluate('window.electronBrowser.getTerminalTaskResults()');return rows.items.length===0;});
 assert.notEqual(backend.list(context).records[0].acknowledgedAtMs,null);assert.equal(backend.list(context).records[0].result.taskStatus,'Suspended');

 sidecarPid=processRows().find(row=>row.parent===child.pid&&row.command.includes(env.OYVYO_AGENT_BIN))?.pid;assert.ok(sidecarPid,'Observe the actual main-owned Rust sidecar');
 const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 await evaluate('window.electronBrowser.closeWindow()').catch(()=>{});
 let exit,timer;try{exit=await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),20000);})]);}finally{clearTimeout(timer);}assert.ok(exit,'Manual last-window close must complete actual main shutdown');assert.equal(exit.code,0);assert.equal(exit.signal,null);
 assert.ok(!processRows().some(row=>row.pid===sidecarPid&&row.command.includes(env.OYVYO_AGENT_BIN)),'The observed main-owned sidecar must be stopped');
 const diagnosticDir=path.join(root,'logs'),diagnostics=fs.existsSync(diagnosticDir)?fs.readdirSync(diagnosticDir).flatMap(file=>fs.readFileSync(path.join(diagnosticDir,file),'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line))):[];
 assert.ok(diagnostics.some(entry=>entry.event==='session-start'));assert.ok(diagnostics.some(entry=>entry.event==='session-end'));
 assert.ok(!logs.join('').includes('Shutdown persistence failed'));
 assert.notEqual(backend.list(context).records[0].acknowledgedAtMs,null);assert.equal(backend.list(context).records[0].result.taskStatus,'Suspended');
 const report={passed:true,actualCheckoutMainBootstrap:true,actualReactAppVisible:true,actualSandboxedPreload:true,createTabBridgePresent:surface.bridge,actualResultReadAndContinuationIpc:true,unknownContinuationDenied:true,actualMainOwnedRustSidecar:true,actualManualLastWindowClose:true,actualMainShutdownResources:true,actualProcessExitClean:true,observedSidecarStopped:true,diagnosticSessionEnd:true,isolatedUserData:true,outboundProxyAndDnsRestrictedByFixture:true,networkIsolationAttested:false,syntheticAcceptedHistoricalReceipt:true,actualAppHistoricalResultCardAndAck:true,historicalPendingStatusUnchanged:true,resultAckSurvivesActualShutdown:true,noContinuationInventedFromHistory:true,actualTerminalAgentAction:false,terminalPublicationNotExercised:true,activeTaskDrainNotExercised:true,operationalTaskRestoreNotExercised:true,actualOsBeforeUnloadDialog:false,packagedApp:false,realModelQualityAttested:false,platform:process.platform,arch:process.arch,acceptance:'not-attested'};
 if(process.env.OYVYO_TERMINAL_MAIN_LIFECYCLE_REPORT)fs.writeFileSync(process.env.OYVYO_TERMINAL_MAIN_LIFECYCLE_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){console.error('Real main lifecycle smoke failed:',error);process.exitCode=1;fs.writeFileSync('/tmp/oyvyo-main-terminal-lifecycle-failure.log',logs.join(''));}
finally{await connection?.close().catch(()=>{});if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)]);if(child.exitCode===null)child.kill('SIGKILL');}if(sidecarPid){const row=processRows().find(row=>row.pid===sidecarPid);if(row?.command.includes('oyvyo-agent'))try{process.kill(sidecarPid,'SIGTERM');}catch{}}fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
