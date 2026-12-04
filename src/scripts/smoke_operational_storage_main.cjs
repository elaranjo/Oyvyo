/* Real checkout main/profile IPC/native cleanup hook/SQLite and manual shutdown.
 * External seed process supplies pre-existing task records, not an active main task.
 * No model, agent-driven terminal close, OS-dialog or packaged-runtime claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net'),http=require('node:http');
const assert=require('node:assert/strict');
const crypto=require('node:crypto');
const {spawn,execFileSync}=require('node:child_process');
const CDP=require('chrome-remote-interface');
const electron=require('electron');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-main-storage-release-'));
let child,connection,modelServer;const logs=[];let sidecarPid;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(check,timeout=30000){const until=Date.now()+timeout;let last;while(Date.now()<until){try{const value=await check();if(value)return value;}catch(error){last=error;}if(child&&child.exitCode!==null)throw new Error(`Main process exited before observation: ${child.exitCode}`);await delay(100);}throw new Error(`Lifecycle condition timed out: ${last?.message??'not ready'}`);}
async function evaluate(expression){const value=await connection.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});if(value.exceptionDetails)throw new Error(value.exceptionDetails.text);return value.result.value;}
function processRows(){return execFileSync('ps',['-axo','pid=,ppid=,command='],{encoding:'utf8'}).trim().split('\n').map(line=>{const match=line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);return match?{pid:Number(match[1]),parent:Number(match[2]),command:match[3]}:null;}).filter(Boolean);}
(async()=>{try{
 assert.notEqual(process.platform,'win32','This probe currently records native Unix process ownership; use the Windows runner for Windows acceptance.');
 const legacyMode=process.env.OYVYO_SMOKE_LEGACY_MODE;
 let modelRequests=0,modelEndpoint;
 if(process.env.OYVYO_SMOKE_DISCOVERY){
  modelServer=http.createServer((req,res)=>{
   const attempt=++modelRequests;
   setTimeout(()=>{res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({models:[{name:attempt===1?'stale:latest':'current:latest'}]}));},attempt===1?1500:10);
  });
  await new Promise(resolve=>modelServer.listen(0,'127.0.0.1',resolve));
  modelEndpoint=`http://127.0.0.1:${modelServer.address().port}`;
 }
 if(legacyMode||modelEndpoint){
  assert.ok(!legacyMode||['off','embedded'].includes(legacyMode));
  const userData=path.join(root,'user-data');
  fs.mkdirSync(path.join(userData,'models'),{recursive:true});
  fs.writeFileSync(path.join(userData,'models','fixture-weight'),'preserve');
  fs.writeFileSync(path.join(userData,'settings.json'),JSON.stringify({
   provider:legacyMode==='embedded'?'embedded':'ollama',ollamaUrl:modelEndpoint||'http://localhost:11434',
   models:{controller:'fixture',perception:'fixture',action:'fixture',planning:'fixture'},
   laya:{mode:'off'},simulateHuman:true,aiControlEnabled:false,useEmbeddedModels:legacyMode==='embedded'
  }));
 }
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
 if(process.env.OYVYO_SMOKE_ENDPOINT_UI==='1'){
  const before=await evaluate('window.electronBrowser.getSettings()');assert.equal(before.success,true);
  const unsafe='http://synthetic-user:synthetic-secret@localhost:11434/?token=synthetic-token';
  const direct=await evaluate(`window.electronBrowser.updateSettings({...(${JSON.stringify(before.settings)}),ollamaUrl:${JSON.stringify(unsafe)}})`);
  assert.deepEqual(direct,{success:false,error:'INVALID_OLLAMA_ENDPOINT'});
  assert.equal((await evaluate('window.electronBrowser.getSettings()')).settings.ollamaUrl,before.settings.ollamaUrl);
  await evaluate("document.querySelector('button[title*=\"Configurações\"]').click()");
  await waitFor(()=>evaluate("Boolean(document.querySelector('.settings-modal-overlay.active'))"));
  await evaluate("Array.from(document.querySelectorAll('.settings-nav-item')).find(item=>item.textContent.includes('Agente Oyvyo')).click()");
  await waitFor(()=>evaluate("Boolean(document.querySelector('.settings-modal-overlay.active input[placeholder=\"http://localhost:11434\"]'))"));
  await evaluate("(()=>{const input=document.querySelector('.settings-modal-overlay.active input[placeholder=\"http://localhost:11434\"]');input.focus();input.select()})()");
  await connection.Input.insertText({text:unsafe});
  await waitFor(()=>evaluate("document.querySelector('[id=ollama-endpoint-error]')?.textContent.includes('sem usuário')"));
  assert.equal(await evaluate("document.querySelector('input[placeholder=\"http://localhost:11434\"]').getAttribute('aria-invalid')"),'true');
  await delay(400);
  const state=await evaluate("({stored:localStorage.getItem('abytu-browser-settings'),body:document.querySelector('.settings-modal-overlay.active').innerText})");
  assert.ok(!state.stored.includes('synthetic-secret')&&!state.stored.includes('synthetic-token'));
  assert.equal((await evaluate('window.electronBrowser.getSettings()')).settings.ollamaUrl,before.settings.ollamaUrl);
  const settingsFile=path.join(root,'user-data','settings.json');
  if(fs.existsSync(settingsFile)){const disk=fs.readFileSync(settingsFile,'utf8');assert.ok(!disk.includes('synthetic-secret')&&!disk.includes('synthetic-token'));}
  await evaluate("(()=>{const input=document.querySelector('.settings-modal-overlay.active input[placeholder=\"http://localhost:11434\"]');input.focus();input.select()})()");
  await connection.Input.insertText({text:'http://127.0.0.1:11434'});
  await waitFor(async()=> (await evaluate('window.electronBrowser.getSettings()')).settings.ollamaUrl==='http://127.0.0.1:11434');
  assert.equal(await evaluate("document.querySelector('input[placeholder=\"http://localhost:11434\"]').getAttribute('aria-invalid')"),'false');
  let writeFailureVerified=false;
  if(process.env.OYVYO_SMOKE_SETTINGS_WRITE_FAILURE==='1'){
   const previous=fs.readFileSync(settingsFile,'utf8'),collision=`${settingsFile}.${child.pid}.tmp`;
   const settings=await evaluate('window.electronBrowser.getSettings()');assert.equal(settings.success,true);
   try{
    fs.mkdirSync(collision);
    const rejected=await evaluate(`window.electronBrowser.updateSettings({...(${JSON.stringify(settings.settings)}),language:${JSON.stringify(settings.settings.language==='en'?'pt-BR':'en')}})`);
    assert.deepEqual(rejected,{success:false,error:'SETTINGS_PERSISTENCE_FAILED'});
    assert.equal(fs.readFileSync(settingsFile,'utf8'),previous);writeFailureVerified=true;
   }finally{fs.rmSync(collision,{recursive:true,force:true});}
  }
  sidecarPid=processRows().find(row=>row.parent===child.pid&&row.command.includes(env.OYVYO_AGENT_BIN))?.pid;
  const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
  await evaluate('window.electronBrowser.closeWindow()').catch(()=>{});
  let exit,timer;try{exit=await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),20000);})]);}finally{clearTimeout(timer);}assert.ok(exit);assert.equal(exit.code,0);
  const files=[__filename,'src/main/ipc.ts','src/main/settings.ts','src/ui/App.tsx','src/ui/SettingsPanel.tsx','dist/main/ipc.js','dist/main/settings.js','dist/ui/bundle.js',env.OYVYO_AGENT_BIN];
  const report={passed:true,actualCheckoutMain:true,actualReactInputAndPreloadIpc:true,isolatedProfile:true,syntheticValuesOnly:true,invalidRejectedWithoutPersistence:true,renderedErrorAndAriaInvalid:true,validEndpointSaved:true,writeFailureVerified,realModel:false,packagedApp:false,sha256:Object.fromEntries(files.map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]))};
  if(process.env.OYVYO_STORAGE_MAIN_REPORT)fs.writeFileSync(process.env.OYVYO_STORAGE_MAIN_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));return;
 }
 await evaluate("document.querySelector('button[title=\"Alternar Painel do Agente Oyvyo\"]').click()");
 await waitFor(()=>evaluate("Boolean(document.querySelector('.agent-sidebar:not(.hidden)'))"));
 const laya=await evaluate('window.electronBrowser.getLayaStatus()');
 assert.equal(laya.state,'unavailable');
 await delay(1200);
 if(legacyMode==='embedded'){
  await evaluate("document.querySelector('.agent-sidebar textarea').focus()");
  await connection.Input.insertText({text:'Teste sintético do provedor indisponível'});
  await connection.Input.dispatchKeyEvent({type:'keyDown',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await connection.Input.dispatchKeyEvent({type:'keyUp',key:'Enter',code:'Enter',windowsVirtualKeyCode:13});
  await waitFor(()=>evaluate("document.querySelector('.agent-sidebar').innerText.includes('Os modelos embarcados estão desativados. Selecione um provedor externo nas configurações.')"));
 }
 if(modelEndpoint){
  assert.equal(modelRequests,0,'Idle boot and chat must not discover models');
  await evaluate("document.querySelector('button[title^=\"Configurações\"]').click()");
  await waitFor(()=>modelRequests>0);
  assert.ok(await evaluate("Boolean(document.querySelector('.settings-modal-overlay.active'))"));
  await evaluate("document.querySelector('.settings-modal-overlay.active button[title^=\"Fechar\"]').click()");
  await evaluate("document.querySelector('button[title^=\"Configurações\"]').click()");
  await waitFor(()=>modelRequests>=2);
  await waitFor(()=>evaluate("Array.from(document.querySelectorAll('.settings-modal-overlay.active option')).some(option=>option.value==='current:latest')"));
  await delay(1800);
  assert.equal(await evaluate("Array.from(document.querySelectorAll('.settings-modal-overlay.active option')).some(option=>option.value==='stale:latest')"),false,'Late model list must not replace the current request');
 }
 if(legacyMode||modelEndpoint){
  const settings=await evaluate('window.electronBrowser.getSettings()');
  assert.equal(settings.settings.provider,legacyMode==='embedded'?'embedded':'ollama');
  assert.equal(settings.settings.laya.mode,'off');
  assert.equal(fs.readFileSync(path.join(root,'user-data','models','fixture-weight'),'utf8'),'preserve');
 }else{
  assert.equal(fs.existsSync(path.join(root,'user-data','models')),false,'Idle startup must not create the embedded model directory');
 }
 const savedSettings=await evaluate(`(async()=>{const current=await window.electronBrowser.getSettings();
  const updated=await window.electronBrowser.updateSettings({...current.settings,language:current.settings.language==='en'?'pt-BR':'en'});
  const reread=await window.electronBrowser.getSettings();return {success:updated.success,applied:updated.settings?.laya?.mode,reread:reread.settings?.laya?.mode};})()`);
 assert.deepEqual(savedSettings,{success:true,applied:'off',reread:'off'});
 assert.equal(JSON.parse(fs.readFileSync(path.join(root,'user-data','settings.json'),'utf8')).laya.mode,'off');
 assert.equal((await evaluate('window.electronBrowser.getLayaStatus()')).state,'unavailable');
 if(!legacyMode&&!modelEndpoint)assert.equal(fs.existsSync(path.join(root,'user-data','models')),false,'Saving settings must not create the embedded model directory');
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
 const hashedFiles=[__filename,'src/main.ts','src/main/settings.ts','src/security/agent_data_policy.ts','dist/main.js','dist/main/settings.js','dist/security/agent_data_policy.js','dist/electron-main.js',env.OYVYO_AGENT_BIN];
 const sha256=Object.fromEntries(hashedFiles.map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
 const report={passed:true,actualCheckoutMainBootstrap:true,idleModelsDirectoryAbsent:!legacyMode&&!modelEndpoint,settingsSavedOffViaIpc:true,legacyProfile:legacyMode||null,embeddedChatUnavailable:legacyMode==='embedded',discoveryRequests:modelEndpoint?modelRequests:null,actualReactSurfaceVisible:true,idleChatOpened:true,layaUnavailable:true,actualPreloadBridge:surface.bridge,actualProfileCreateDeleteIpc:true,actualMainNativeStorageHook:true,cleanupFailureVetoAndExplicitRetry:true,unknownJournalVersionIsInjectedFixture:true,externalSeedIsHistoricalFixture:true,mainActiveTaskDrain:false,normalDirectoryRemovedAfterNativeAck:true,persistentTombstoneAndExactProfileRowsVerifiedByPython:true,actualMainOwnedSidecarStopped:true,actualManualLastWindowShutdown:true,privateWindowTeardown:false,modelInference:false,packagedApp:false,acceptance:'not-attested',platform:process.platform,arch:process.arch,sha256};
 if(process.env.OYVYO_STORAGE_MAIN_REPORT)fs.writeFileSync(process.env.OYVYO_STORAGE_MAIN_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){console.error('Real main storage release failed:',error);process.exitCode=1;fs.writeFileSync('/tmp/oyvyo-main-storage-release-failure.log',logs.join(''));}
finally{if(modelServer)await new Promise(resolve=>modelServer.close(resolve));await connection?.close().catch(()=>{});if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)]);if(child.exitCode===null)child.kill('SIGKILL');}if(sidecarPid){const row=processRows().find(row=>row.pid===sidecarPid);if(row?.command.includes('oyvyo-agent'))try{process.kill(sidecarPid,'SIGTERM');}catch{}}fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
