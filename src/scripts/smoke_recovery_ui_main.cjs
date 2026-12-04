/* Actual checkout main/React ChatPanel/preload/profile catalog with a saved
 * native checkpoint seeded by a separate process. No active restored main task,
 * model-quality, OS-dialog or installed-runtime claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const CDP=require('chrome-remote-interface');
const http=require('node:http');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const electron=require('electron');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-main-recovery-catalog-'));
let child,connection,seeder,pageServer;const logs=[];let sidecarPid;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(check,timeout=30000){const until=Date.now()+timeout;let last;while(Date.now()<until){try{const value=await check();if(value)return value;}catch(error){last=error;}if(child&&child.exitCode!==null)throw new Error(`Main process exited before observation: ${child.exitCode}`);await delay(100);}throw new Error(`Lifecycle condition timed out: ${last?.message??'not ready'}`);}
async function evaluate(expression){const value=await connection.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});if(value.exceptionDetails)throw new Error(value.exceptionDetails.text);return value.result.value;}
function processRows(){return execFileSync('ps',['-axo','pid=,ppid=,command='],{encoding:'utf8'}).trim().split('\n').map(line=>{const match=line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);return match?{pid:Number(match[1]),parent:Number(match[2]),command:match[3]}:null;}).filter(Boolean);}
(async()=>{try{
 assert.notEqual(process.platform,'win32','This probe currently records native Unix process ownership; use the Windows runner for Windows acceptance.');
 const listener=net.createServer();await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
 const packaged=process.env.OYVYO_PACKAGED_APP ? path.resolve(process.env.OYVYO_PACKAGED_APP) : undefined;
 const sidecar=packaged ? path.resolve(packaged,'../../Resources/bin/oyvyo-agent') : path.resolve('target/release/oyvyo-agent');
 const env={...process.env,OYVYO_AGENT_BIN:sidecar,OYVYO_LLAMA_SERVER:path.resolve('build-resources/llama-runtime/llama-server'),OYVYO_BROWSER_SMOKE_DIAGNOSTICS:'1',
  HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',ALL_PROXY:'http://127.0.0.1:1'};
 delete env.ELECTRON_RUN_AS_NODE;delete env.NODE_OPTIONS;
 child=spawn(packaged||electron,[...(packaged?[]:[path.resolve('dist/electron-main.js')]),`--user-data-dir=${path.join(root,'user-data')}`,`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost','--no-first-run','--no-default-browser-check'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',chunk=>logs.push(String(chunk)));child.stderr.on('data',chunk=>logs.push(String(chunk)));
 const target=await waitFor(async()=>{const targets=await CDP.List({host:'127.0.0.1',port});return targets.find(target=>target.type==='page'&&/index\.html/.test(target.url));});
 connection=await CDP({host:'127.0.0.1',port,target});
 const surface=await waitFor(async()=>{const value=await evaluate(`(()=>{const tabs=document.querySelector('.tabs-list'),bounds=tabs?.getBoundingClientRect();return{bridge:typeof window.electronBrowser?.createTab==='function',resultList:typeof window.electronBrowser?.getTerminalTaskResults==='function',resultContinue:typeof window.electronBrowser?.continueTerminalTaskResult==='function',visible:!!bounds&&bounds.width>0&&bounds.height>0,tabs:document.querySelectorAll('.tab-item').length}})()`);return value.bridge&&value.resultList&&value.resultContinue&&value.visible&&value.tabs>0?value:null;});
 const status=await waitFor(async()=>{const value=await evaluate('window.electronBrowser.getRustSidecarStatus()');return value.state==='ready'?value:null;});assert.ok(status.capabilities.includes('agent.terminal-task-continuation.v1'));
 const normal=await evaluate('window.electronBrowser.getCurrentProfile()');assert.equal(normal.success,true);assert.ok(normal.profile.partition.startsWith('persist:'));
 assert.equal(await evaluate('typeof window.electronBrowser.listOperationalRecoveryTasks'),'function');const normalCatalog=await evaluate('window.electronBrowser.listOperationalRecoveryTasks()');assert.equal(normalCatalog.success,true,JSON.stringify(normalCatalog));assert.equal(normalCatalog.profileId,normal.profile.id);assert.equal(normalCatalog.partition,normal.profile.partition);assert.equal(normalCatalog.availability,'available');assert.deepEqual(normalCatalog.entries,[]);
 fs.mkdirSync(path.join(root,'user-data','profiles',normal.profile.id),{recursive:true});
 seeder=new RustSidecarClient({executablePath:env.OYVYO_AGENT_BIN,env:{...process.env,OYVYO_USER_DATA_DIR:path.join(root,'user-data')}});assert.equal((await seeder.start()).state,'ready');
 await seeder.startTask('main-ui-saved','Inspect saved public task',false,normal.profile.id,'historical-tab','direct_local_action',40,[],undefined,'historical-window',{kind:'normal',profile_id:normal.profile.id});
 await seeder.writeTaskCheckpoint('main-ui-saved',{kind:'normal',profile_id:normal.profile.id},text=>({text,needs_user_input:false}),{isCurrent:()=>true});await seeder.stop(1500);seeder=null;
 const seeded=await evaluate('window.electronBrowser.listOperationalRecoveryTasks()');assert.equal(seeded.success,true);assert.equal(seeded.entries.length,1);assert.equal(seeded.entries[0].task_id,'main-ui-saved');assert.equal(seeded.entries[0].active_owner,false);
 pageServer=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Recovery UI source</title><h1>Public source</h1>');});await new Promise(resolve=>pageServer.listen(0,'127.0.0.1',resolve));
 await evaluate(`window.electronBrowser.createTab('http://127.0.0.1:${pageServer.address().port}/')`);
 await evaluate("document.querySelector('.agent-toggle-btn').click()");
 await waitFor(async()=>await evaluate("document.querySelectorAll('[data-recovery-task=main-ui-saved]').length")===1);
 await waitFor(async()=>await evaluate("document.querySelector('[data-recovery-resume=main-ui-saved]').disabled")===false);
 const readActualUi=()=>evaluate("(()=>{const section=document.querySelector('[data-testid=operational-recovery]'),r=section.getBoundingClientRect(),button=section.querySelector('[data-recovery-resume]');return {visible:r.width>0&&r.height>0&&r.right<=innerWidth&&r.bottom<=innerHeight,objective:section.innerText.includes('Inspect saved public task'),button:!button.disabled}})()");
 await waitFor(async()=>{const ui=await readActualUi();return ui.visible&&ui.objective&&ui.button;});
 const actualUi=await readActualUi();assert.equal(actualUi.visible,true);assert.equal(actualUi.objective,true);assert.equal(actualUi.button,true);
 const unchanged=await evaluate('window.electronBrowser.listOperationalRecoveryTasks()');assert.equal(unchanged.entries[0].revision,seeded.entries[0].revision);assert.equal(unchanged.entries[0].record_sha256,seeded.entries[0].record_sha256);assert.equal(unchanged.entries[0].active_owner,false);
 if(process.env.OYVYO_RECOVERY_UI_MAIN_SCREENSHOT){const capture=await connection.Page.captureScreenshot({format:'png'});fs.writeFileSync(process.env.OYVYO_RECOVERY_UI_MAIN_SCREENSHOT,Buffer.from(capture.data,'base64'));}
 const initialSidecar=processRows().find(row=>row.parent===child.pid&&row.command.includes(env.OYVYO_AGENT_BIN))?.pid;assert.ok(initialSidecar);
 const partitions=[];
 for(let index=0;index<2;index++){
  await waitFor(async()=>{try{return (await evaluate('window.electronBrowser.openPrivateWindow()'))?.success;}catch{return false;}});
  const privateTarget=await waitFor(async()=>{const targets=await CDP.List({host:'127.0.0.1',port});return targets.find(item=>item.id!==target.id&&item.type==='page'&&/index\.html/.test(item.url));});
  const privateConnection=await CDP({host:'127.0.0.1',port,target:privateTarget});
  const privateEval=async expression=>{const response=await privateConnection.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});if(response.exceptionDetails)throw new Error(response.exceptionDetails.text);return response.result.value;};
  try{
   const context=await waitFor(async()=>{const current=await privateEval('window.electronBrowser?.getCurrentProfile()');return current?.success?current.profile:null;});
   const privateCatalog=await privateEval('window.electronBrowser.listOperationalRecoveryTasks()');assert.equal(privateCatalog.success,true);assert.equal(privateCatalog.profileId,context.id);assert.equal(privateCatalog.partition,context.partition);assert.equal(privateCatalog.availability,'private_context');assert.deepEqual(privateCatalog.entries,[]);assert.equal(privateCatalog.destination,null);
   await privateEval("document.querySelector('.agent-toggle-btn').click()");await privateEval('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');assert.equal(await privateEval("document.querySelectorAll('[data-recovery-task]').length"),0);
   assert.equal(context.id,normal.profile.id);assert.ok(context.partition.startsWith('private:'));assert.ok(!partitions.includes(context.partition));partitions.push(context.partition);
   assert.equal(await privateEval("localStorage.getItem('scoped-drain-sentinel')"),null);
   await privateEval("localStorage.setItem('scoped-drain-sentinel','EPHEMERAL_PRIVATE_DRAIN_VALUE')");
   assert.equal(await privateEval("localStorage.getItem('scoped-drain-sentinel')"),'EPHEMERAL_PRIVATE_DRAIN_VALUE');
   await privateEval('window.electronBrowser.closeWindow()').catch(()=>{});
   await waitFor(async()=>!(await CDP.List({host:'127.0.0.1',port})).some(item=>item.id===privateTarget.id));
  }finally{await privateConnection.close().catch(()=>{});}
  await waitFor(()=>logs.join('').split('clear-storage-finished').length-1>=index+1);
  const current=await evaluate('window.electronBrowser.getCurrentProfile()');assert.equal(current.profile.partition,normal.profile.partition);
 }
 assert.ok(processRows().some(row=>row.pid===initialSidecar&&row.parent===child.pid),'The same native sidecar survives both private-session releases');
 const scan=directory=>{for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=path.join(directory,entry.name);if(entry.isDirectory())scan(file);else if(entry.isFile())assert.ok(!fs.readFileSync(file).includes(Buffer.from('EPHEMERAL_PRIVATE_DRAIN_VALUE')),`Private fixture value persisted in ${entry.name}`);}};
 sidecarPid=processRows().find(row=>row.parent===child.pid&&row.command.includes(env.OYVYO_AGENT_BIN))?.pid;assert.ok(sidecarPid,'Observe the actual main-owned Rust sidecar');
 const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 await evaluate('window.electronBrowser.closeWindow()').catch(()=>{});
 let exit,timer;try{exit=await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),20000);})]);}finally{clearTimeout(timer);}assert.ok(exit,'Manual last-window close must complete actual main shutdown');assert.equal(exit.code,0);assert.equal(exit.signal,null);
 assert.ok(!processRows().some(row=>row.pid===sidecarPid&&row.command.includes(env.OYVYO_AGENT_BIN)),'The observed main-owned sidecar must be stopped');
 scan(path.join(root,'user-data'));
 const report={passed:true,readOnlyOperationalRecoveryCatalogNormalAndPrivate:true,productionRecoveryPreloadMethod:true,actualChatPanelRecoverySection:true,actualSavedTaskVisibleAndResumeEnabled:true,openingPanelDoesNotClaimTask:true,privateChatPanelNoNormalSavedTasks:true,actualMainCatalogRegistration:true,restoredTaskExecution:false,actualCheckoutMainBootstrap:!packaged,actualReactSurfaceVisible:true,actualPreloadBridge:surface.bridge,actualPrivateOpenCloseReopen:true,privatePartitionsDistinct:partitions.length===2,oldLocalStorageAbsentOnReopen:true,privateFixtureValueAbsentFromUserDataScan:true,clearStorageFinishedObserved:true,sameNativeSidecarSurvivedBothReleases:true,normalProfileUnchanged:true,actualManualMainShutdown:true,actualSidecarStopped:true,activeMainAgentTask:false,modelInference:false,packagedApp:Boolean(packaged),platform:process.platform,arch:process.arch,acceptance:'not-attested'};
 if(process.env.OYVYO_RECOVERY_UI_MAIN_REPORT)fs.writeFileSync(process.env.OYVYO_RECOVERY_UI_MAIN_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){console.error('Real main private drain failed:',error);process.exitCode=1;fs.writeFileSync('/tmp/oyvyo-main-recovery-catalog-failure.log',logs.join(''));}
finally{await seeder?.stop(1500).catch(()=>{});pageServer?.closeAllConnections?.();if(pageServer)await new Promise(resolve=>pageServer.close(resolve));await connection?.close().catch(()=>{});if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)]);if(child.exitCode===null)child.kill('SIGKILL');}if(sidecarPid){const row=processRows().find(row=>row.pid===sidecarPid);if(row?.command.includes('oyvyo-agent'))try{process.kill(sidecarPid,'SIGTERM');}catch{}}fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
