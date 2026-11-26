/* Real checkout main/profile IPC/native cleanup hook/SQLite and manual shutdown.
 * External seed process supplies pre-existing task records, not an active main task.
 * No model, agent-driven terminal close, OS-dialog or packaged-runtime claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const CDP=require('chrome-remote-interface');
const electron=require('electron');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-main-storage-release-'));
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
 const created=await evaluate("window.electronBrowser.createProfile({name:'Storage lifecycle fixture'})");assert.equal(created.success,true);const id=created.profile.id;
 // Profile creation is lazy; this fixture provisions pre-existing profile data.
 fs.mkdirSync(path.join(root,'user-data','profiles',id),{recursive:true});
 const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
 const seed=new RustSidecarClient({executablePath:env.OYVYO_AGENT_BIN,env:{...env,OYVYO_USER_DATA_DIR:path.join(root,'user-data')}});
 try{
  assert.equal((await seed.start()).state,'ready');
  await seed.startTask('historical-storage-fixture','Inspect public evidence',false,id,'fixture-tab','direct_local_action',40,[],undefined,undefined,{kind:'normal',profile_id:id});
  await seed.writeTaskCheckpoint('historical-storage-fixture',{kind:'normal',profile_id:id},text=>({text,needs_user_input:false}),{isCurrent:()=>true});
  await seed.writeProfileStore(id,'session',1,{fixture:true});
 }finally{await seed.stop(1500);}
 assert.ok(fs.existsSync(path.join(root,'user-data','profiles',id,'agent-operational.sqlite3')));
 const removed=await evaluate(`window.electronBrowser.deleteProfile(${JSON.stringify(id)})`);assert.equal(removed.success,true,JSON.stringify(removed));
 assert.ok(!fs.existsSync(path.join(root,'user-data','profiles',id)));
 const retired=JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys\nc=sqlite3.connect(sys.argv[1])\np=sys.argv[2]\nprint(json.dumps({'retired':c.execute('select count(*) from retired_agent_profiles where profile_id=?',(p,)).fetchone()[0],'rows':c.execute('select count(*) from session_snapshots where profile_id=?',(p,)).fetchone()[0]}))",path.join(root,'user-data/state/browser-state.sqlite3'),id],{encoding:'utf8'}));
 assert.deepEqual(retired,{retired:1,rows:0});
 const failing=await evaluate("window.electronBrowser.createProfile({name:'Cleanup failure fixture'})");assert.equal(failing.success,true);const failingId=failing.profile.id;
 fs.mkdirSync(path.join(root,'user-data','profiles',failingId),{recursive:true});
 try{
  assert.equal((await seed.start()).state,'ready');
  await seed.startTask('failed-cleanup-fixture','Inspect public evidence',false,failingId,'fixture-tab','direct_local_action',40,[],undefined,undefined,{kind:'normal',profile_id:failingId});
  await seed.writeTaskCheckpoint('failed-cleanup-fixture',{kind:'normal',profile_id:failingId},text=>({text,needs_user_input:false}),{isCurrent:()=>true});
 }finally{await seed.stop(1500);}
 const failingDb=path.join(root,'user-data','profiles',failingId,'agent-operational.sqlite3');
 const version=next=>execFileSync('python3',['-c',"import sqlite3,sys\nc=sqlite3.connect(sys.argv[1]);c.execute('PRAGMA user_version='+sys.argv[2]);c.commit()",failingDb,String(next)],{encoding:'utf8'});
 version(99);
 const veto=await evaluate(`window.electronBrowser.deleteProfile(${JSON.stringify(failingId)})`);assert.equal(veto.success,false);assert.equal(veto.code,'CLEANUP_FAILED');assert.ok(fs.existsSync(failingDb));
 version(2);
 const retried=await evaluate(`window.electronBrowser.deleteProfile(${JSON.stringify(failingId)})`);assert.equal(retried.success,true,JSON.stringify(retried));assert.ok(!fs.existsSync(path.dirname(failingDb)));
 sidecarPid=processRows().find(row=>row.parent===child.pid&&row.command.includes(env.OYVYO_AGENT_BIN))?.pid;assert.ok(sidecarPid,'Observe the actual main-owned Rust sidecar');
 const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 await evaluate('window.electronBrowser.closeWindow()').catch(()=>{});
 let exit,timer;try{exit=await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),20000);})]);}finally{clearTimeout(timer);}assert.ok(exit,'Manual last-window close must complete actual main shutdown');assert.equal(exit.code,0);assert.equal(exit.signal,null);
 assert.ok(!processRows().some(row=>row.pid===sidecarPid&&row.command.includes(env.OYVYO_AGENT_BIN)),'The observed main-owned sidecar must be stopped');
 const report={passed:true,actualCheckoutMainBootstrap:true,actualReactSurfaceVisible:true,actualPreloadBridge:surface.bridge,actualProfileCreateDeleteIpc:true,actualMainNativeStorageHook:true,cleanupFailureVetoAndExplicitRetry:true,unknownJournalVersionIsInjectedFixture:true,externalSeedIsHistoricalFixture:true,mainActiveTaskDrain:false,normalDirectoryRemovedAfterNativeAck:true,persistentTombstoneAndExactProfileRowsVerifiedByPython:true,actualMainOwnedSidecarStopped:true,actualManualLastWindowShutdown:true,privateWindowTeardown:false,modelInference:false,packagedApp:false,acceptance:'not-attested',platform:process.platform,arch:process.arch};
 if(process.env.OYVYO_STORAGE_MAIN_REPORT)fs.writeFileSync(process.env.OYVYO_STORAGE_MAIN_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){console.error('Real main storage release failed:',error);process.exitCode=1;fs.writeFileSync('/tmp/oyvyo-main-storage-release-failure.log',logs.join(''));}
finally{await connection?.close().catch(()=>{});if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)]);if(child.exitCode===null)child.kill('SIGKILL');}if(sidecarPid){const row=processRows().find(row=>row.pid===sidecarPid);if(row?.command.includes('oyvyo-agent'))try{process.kill(sidecarPid,'SIGTERM');}catch{}}fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
