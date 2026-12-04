/* Actual checkout private task lifecycle with pre-existing normal checkpoint isolation.
 * Loopback provider deliberately stalls; no real model, action or package claim. */
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),net=require('node:net');
const crypto=require('node:crypto');
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const CDP=require('chrome-remote-interface');
const electron=require('electron');
const {RustSidecarClient}=require('../../dist/core/rust_sidecar_client');
const http=require('node:http');
const {syntheticIntentAssessment}=require('./chat_benchmark_observation.cjs');
const secret='PRIVATE_ACTIVE_CHAT_DRAIN_SENTINEL';
const conversation=process.env.OYVYO_ACTIVE_CHAT_KIND==='conversation';
const policyFixture=process.env.OYVYO_PRIVATE_POLICY_FIXTURE==='1';
let providerServer,receivedProvider;const providerBodies=[],heldResponses=new Set(),receivedPaths=[],requestDiagnostics=[];
const diagnostics=()=>{const dir=path.join(root,'logs');return fs.existsSync(dir)?fs.readdirSync(dir).flatMap(name=>fs.readFileSync(path.join(dir,name),'utf8').split('\n').filter(Boolean).map(line=>JSON.parse(line))):[];};
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-private-normal-isolation-'));
let child,connection;const logs=[];let sidecarPid;
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(check,timeout=30000){const until=Date.now()+timeout;let last;while(Date.now()<until){try{const value=await check();if(value)return value;}catch(error){last=error;}if(child&&child.exitCode!==null)throw new Error(`Main process exited before observation: ${child.exitCode}`);await delay(100);}throw new Error(`Lifecycle condition timed out: ${last?.message??'not ready'}`);}
async function evaluate(expression){const value=await connection.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});if(value.exceptionDetails)throw new Error(value.exceptionDetails.text);return value.result.value;}
function processRows(){return execFileSync('ps',['-axo','pid=,ppid=,command='],{encoding:'utf8'}).trim().split('\n').map(line=>{const match=line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);return match?{pid:Number(match[1]),parent:Number(match[2]),command:match[3]}:null;}).filter(Boolean);}
(async()=>{try{
 assert.notEqual(process.platform,'win32','This probe currently records native Unix process ownership; use the Windows runner for Windows acceptance.');
 providerServer=http.createServer((request,response)=>{
  receivedPaths.push(request.url);
  if(request.url==='/fixture'){response.setHeader('content-type','text/html');response.end('<title>Active chat drain fixture</title><label for="generic">Generic entry</label><input id="generic"><button>Confirm public result</button>');return;}
  response.setHeader('content-type','application/json');
  if(request.url==='/api/tags'){response.end(JSON.stringify({models:[{name:'fixture-active-chat'}]}));return;}
  if(request.url==='/api/version'){response.end(JSON.stringify({version:'fixture'}));return;}
  let body='';request.on('data',chunk=>body+=chunk);request.on('end',()=>{
   if(request.url==='/api/show'){response.end(JSON.stringify({capabilities:['completion'],details:{families:['llama']},model_info:{}}));return;}
   if(request.url!=='/api/chat'){response.statusCode=404;response.end('{}');return;}
   assert.ok(!body.includes(secret),'Raw private assignment must not reach the provider');
   const input=JSON.parse(body),messages=input.messages||[];
   requestDiagnostics.push({intent:messages.some(message=>String(message.content).includes('Identify the requested deliveries in order')),
    schemaFields:Object.keys(input.format?.properties||{}).filter(key=>['route','intent','deliveries','needs_clarification','status','completed'].includes(key))});
   if(messages.some(message=>String(message.content).includes('Identify the requested deliveries in order'))){
    const objective=messages.at(-1)?.content;
    const intent=syntheticIntentAssessment(objective,conversation?'conversation':'page-read',input.format);
    if(!conversation){intent.deliveries=['browser_action'];intent.required_context=['current_page'];if('reading_scope' in intent)intent.reading_scope='none';}
    response.end(JSON.stringify({message:{role:'assistant',content:JSON.stringify(intent)},done:true}));return;
   }
   providerBodies.push(input);heldResponses.add(response);response.on('close',()=>heldResponses.delete(response));receivedProvider?.();
  });
 });
 await new Promise(resolve=>providerServer.listen(0,'127.0.0.1',resolve));const endpoint=`http://127.0.0.1:${providerServer.address().port}`;const pageUrl=endpoint.replace('127.0.0.1','localhost')+'/fixture';
 const listener=net.createServer();await new Promise(resolve=>listener.listen(0,'127.0.0.1',resolve));const port=listener.address().port;await new Promise(resolve=>listener.close(resolve));
 const env={...process.env,OYVYO_AGENT_BIN:path.resolve('target/release/oyvyo-agent'),OYVYO_LLAMA_SERVER:path.resolve('build-resources/llama-runtime/llama-server'),OYVYO_BROWSER_SMOKE_DIAGNOSTICS:'1',
  NO_PROXY:'127.0.0.1,localhost',no_proxy:'127.0.0.1,localhost',HTTP_PROXY:'http://127.0.0.1:1',HTTPS_PROXY:'http://127.0.0.1:1',ALL_PROXY:'http://127.0.0.1:1'};
 delete env.ELECTRON_RUN_AS_NODE;delete env.NODE_OPTIONS;
 child=spawn(electron,[path.resolve('dist/electron-main.js'),`--user-data-dir=${path.join(root,'user-data')}`,`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--disable-background-networking','--no-proxy-server','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1','--no-first-run','--no-default-browser-check'],{cwd:root,env,stdio:['ignore','pipe','pipe']});
 child.stdout.on('data',chunk=>logs.push(String(chunk)));child.stderr.on('data',chunk=>logs.push(String(chunk)));
 const target=await waitFor(async()=>{const targets=await CDP.List({host:'127.0.0.1',port});return targets.find(target=>target.type==='page'&&/index\.html/.test(target.url));});
 connection=await CDP({host:'127.0.0.1',port,target});
 const surface=await waitFor(async()=>{const value=await evaluate(`(()=>{const tabs=document.querySelector('.tabs-list'),bounds=tabs?.getBoundingClientRect();return{bridge:typeof window.electronBrowser?.createTab==='function',resultList:typeof window.electronBrowser?.getTerminalTaskResults==='function',resultContinue:typeof window.electronBrowser?.continueTerminalTaskResult==='function',visible:!!bounds&&bounds.width>0&&bounds.height>0,tabs:document.querySelectorAll('.tab-item').length}})()`);return value.bridge&&value.resultList&&value.resultContinue&&value.visible&&value.tabs>0?value:null;});
 const status=await waitFor(async()=>{const value=await evaluate('window.electronBrowser.getRustSidecarStatus()');return value.state==='ready'?value:null;});assert.ok(status.capabilities.includes('agent.terminal-task-continuation.v1'));
 sidecarPid=processRows().find(row=>row.parent===child.pid&&row.command.includes(env.OYVYO_AGENT_BIN))?.pid;assert.ok(sidecarPid,'Observe the owned sidecar before exercising failure paths');
 const normal=await evaluate('window.electronBrowser.getCurrentProfile()');assert.equal(normal.success,true);
 const normalDb=path.join(root,'user-data','profiles',normal.profile.id,'agent-operational.sqlite3');fs.mkdirSync(path.dirname(normalDb),{recursive:true});
 const seed=new RustSidecarClient({executablePath:env.OYVYO_AGENT_BIN,env:{...env,OYVYO_USER_DATA_DIR:path.join(root,'user-data')}});
 try{assert.equal((await seed.start()).state,'ready');await seed.startTask('normal-preserved-fixture','Inspect normal public receipt',false,normal.profile.id,'fixture-tab','direct_local_action',40,[],undefined,undefined,{kind:'normal',profile_id:normal.profile.id});await seed.writeTaskCheckpoint('normal-preserved-fixture',{kind:'normal',profile_id:normal.profile.id},text=>({text,needs_user_input:false}),{isCurrent:()=>true});}finally{await seed.stop(1500);}
 const readNormal=()=>JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys,hashlib\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select task_id,revision,payload,checksum,previous_payload,previous_checksum from checkpoints order by task_id').fetchall()\nfor x in r: assert hashlib.sha256(x[2].encode()).hexdigest()==x[3]\nprint(json.dumps(r))",normalDb],{encoding:'utf8'}));
 const normalBefore=readNormal();assert.equal(normalBefore.length,1);const offeredNormal=await evaluate('window.electronBrowser.listOperationalRecoveryTasks()');assert.equal(offeredNormal.success,true);assert.ok(offeredNormal.entries.some(entry=>entry.task_id==='normal-preserved-fixture'));
 const priorSettings=await evaluate('window.electronBrowser.getSettings()');
 const configured=await evaluate(`window.electronBrowser.updateSettings(${JSON.stringify({...priorSettings.settings,provider:'ollama',ollamaUrl:endpoint,models:{controller:'fixture-active-chat',perception:'fixture-active-chat',action:'fixture-active-chat',planning:'fixture-active-chat'},useEmbeddedModels:false,simulateHuman:false,aiControlEnabled:false,allowRemoteScreenshotAnalysis:false})})`);assert.equal(configured.success,true,JSON.stringify(configured));
 assert.equal((await evaluate('window.electronBrowser.openPrivateWindow()')).success,true);
 const privateTarget=await waitFor(async()=>{const list=await CDP.List({host:'127.0.0.1',port});return list.find(item=>item.id!==target.id&&item.type==='page'&&/index\.html/.test(item.url));});
 const privateConnection=await CDP({host:'127.0.0.1',port,target:privateTarget});
 const privateEval=async expression=>{const result=await privateConnection.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw new Error(result.exceptionDetails.text);return result.result.value;};
 const context=await waitFor(async()=>{const data=await privateEval('window.electronBrowser?.getCurrentProfile()');return data?.success?data.profile:null;});assert.ok(context.partition.startsWith('private:'));assert.equal(context.id,normal.profile.id);const privateCatalog=await privateEval('window.electronBrowser.listOperationalRecoveryTasks()');assert.equal(privateCatalog.availability,'private_context');assert.deepEqual(privateCatalog.entries,[]);
 if(policyFixture){const settings=await privateEval('window.electronBrowser.getSettings()');assert.equal(settings.settings.allowRemoteScreenshotAnalysis,false);const granted=await privateEval(`window.electronBrowser.updateSettings({...(${JSON.stringify(settings.settings)}),allowRemoteScreenshotAnalysis:true})`);assert.equal(granted.success,true);assert.equal((await privateEval('window.electronBrowser.getSettings()')).settings.allowRemoteScreenshotAnalysis,true);assert.equal((await evaluate('window.electronBrowser.getSettings()')).settings.allowRemoteScreenshotAnalysis,false);}
 const navigate=await privateEval(`window.electronBrowser.navigate(${JSON.stringify(pageUrl)})`);assert.equal(navigate.success,true,JSON.stringify(navigate));
 const pageTarget=await waitFor(async()=>{const list=await CDP.List({host:'127.0.0.1',port});return list.find(item=>item.url===pageUrl);});
 const page=await CDP({host:'127.0.0.1',port,target:pageTarget});await waitFor(async()=>{const state=await page.Runtime.evaluate({expression:"!!document.getElementById('generic')",returnByValue:true});return state.result.value;}).catch(async error=>{console.error('Page fixture diagnostics',receivedPaths,(await page.Runtime.evaluate({expression:'({url:location.href,title:document.title,text:document.body?.innerText?.slice(0,200)})',returnByValue:true})).result.value);throw error;});
 const received=new Promise(resolve=>receivedProvider=resolve);
 await privateEval(`(()=>{window.activeChatResult=null;window.electronBrowser.sendChat(${JSON.stringify(conversation?'Oi':'Preencha senha="'+secret+'" no campo Generic entry e confirme o recibo público.')}).then(value=>window.activeChatResult=value,error=>window.activeChatResult={error:String(error)});return true;})()`);
 await waitFor(()=>providerBodies.length>0,15000);await received;
 assert.equal((await privateEval('window.electronBrowser.getAgentStatus()')).busy,true);assert.equal(diagnostics().some(item=>item.event==='rust-task-start'),!conversation,'Only the automation route admits a native task');assert.ok(diagnostics().some(item=>item.event==='agent-operational-checkpoint-committed'),'Observe actual private operational checkpoint commits before teardown');
 const value=await page.Runtime.evaluate({expression:"document.getElementById('generic').value",returnByValue:true});assert.equal(value.result.value,'');await page.close();
 await privateEval('window.electronBrowser.closeWindow()').catch(()=>{});
 await waitFor(async()=>!(await CDP.List({host:'127.0.0.1',port})).some(item=>item.id===privateTarget.id),10000);await privateConnection.close().catch(()=>{});
 await waitFor(()=>logs.join('').includes('clear-storage-finished'),10000);
 assert.equal((await evaluate('window.electronBrowser.getAgentStatus()')).busy,false);
 await waitFor(()=>heldResponses.size===0,2000);assert.equal(providerBodies.length,1,'No planning retry after private close');
 assert.equal((await evaluate('window.electronBrowser.openPrivateWindow()')).success,true);
 const reopenedTarget=await waitFor(async()=>{const list=await CDP.List({host:'127.0.0.1',port});return list.find(item=>item.id!==target.id&&item.type==='page'&&/index\.html/.test(item.url));});
 const reopened=await CDP({host:'127.0.0.1',port,target:reopenedTarget});
 const evaluateReopened=async expression=>(await reopened.Runtime.evaluate({expression,awaitPromise:true,returnByValue:true})).result.value;
 const next=await waitFor(async()=>{const result=await evaluateReopened('window.electronBrowser?.getCurrentProfile()');return result?.success?result.profile:null;});assert.notEqual(next.partition,context.partition);
 if(policyFixture){assert.equal((await evaluateReopened('window.electronBrowser.getSettings()')).settings.allowRemoteScreenshotAnalysis,false);assert.equal((await evaluate('window.electronBrowser.getSettings()')).settings.allowRemoteScreenshotAnalysis,false);}
 const results=await evaluateReopened('window.electronBrowser.getTerminalTaskResults()');assert.equal(results.items.length,0);assert.equal(results.continuations.length,0);
 assert.equal((await evaluateReopened('window.electronBrowser.getAgentStatus()')).busy,false);
 await evaluateReopened('window.electronBrowser.closeWindow()').catch(()=>{});await waitFor(async()=>!(await CDP.List({host:'127.0.0.1',port})).some(item=>item.id===reopenedTarget.id));await reopened.close().catch(()=>{});
 await waitFor(()=>logs.join('').split('clear-storage-finished').length-1>=2);
 sidecarPid=processRows().find(row=>row.parent===child.pid&&row.command.includes(env.OYVYO_AGENT_BIN))?.pid;assert.ok(sidecarPid,'Observe the actual main-owned Rust sidecar');
 const exited=new Promise(resolve=>child.once('exit',(code,signal)=>resolve({code,signal})));
 await evaluate('window.electronBrowser.closeWindow()').catch(()=>{});
 let exit,timer;try{exit=await Promise.race([exited,new Promise(resolve=>{timer=setTimeout(()=>resolve(null),20000);})]);}finally{clearTimeout(timer);}assert.ok(exit,'Manual last-window close must complete actual main shutdown');assert.equal(exit.code,0);assert.equal(exit.signal,null);
 assert.ok(!processRows().some(row=>row.pid===sidecarPid&&row.command.includes(env.OYVYO_AGENT_BIN)),'The observed main-owned sidecar must be stopped');
 const scan=directory=>{for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=path.join(directory,entry.name);if(entry.isDirectory())scan(file);else if(entry.isFile())assert.ok(!fs.readFileSync(file).includes(Buffer.from(secret)),`Private fixture value persisted in ${entry.name}`);}};
 const files=[];const list=directory=>{for(const entry of fs.readdirSync(directory,{withFileTypes:true})){const file=path.join(directory,entry.name);if(entry.isDirectory())list(file);else files.push(file);}};list(path.join(root,'user-data'));assert.deepEqual(files.filter(file=>path.basename(file)==='agent-operational.sqlite3'),[normalDb]);assert.deepEqual(readNormal(),normalBefore);
 const rows=JSON.parse(execFileSync('python3',['-c',"import sqlite3,json,sys\nc=sqlite3.connect(sys.argv[1])\nresult={}\nfor name in ['session_checkpoints','verified_agent_experiences']:\n exists=c.execute(\"select count(*) from sqlite_master where type='table' and name=?\",(name,)).fetchone()[0]\n result[name]=c.execute('select count(*) from '+name).fetchone()[0] if exists else 0\nprint(json.dumps(result))",path.join(root,'user-data/state/browser-state.sqlite3')],{encoding:'utf8'}));assert.deepEqual(rows,{session_checkpoints:0,verified_agent_experiences:0});
 scan(path.join(root,'user-data'));scan(path.join(root,'logs'));assert.ok(!logs.join('').includes(secret));assert.ok(!diagnostics().some(item=>item.event==='command-executed'));
 const report={passed:true,actualCheckoutMainBootstrap:true,actualReactSurfaceVisible:true,actualPreloadBridge:surface.bridge,actualPrivateChatIpc:true,actualRuntimeNativeTaskAdmission:!conversation,actualPrivateOperationalCaptureCommits:true,route:conversation?'direct-chat':'browser-task',privateInputAssignmentExercised:!conversation,actualProviderRequestObserved:true,providerIsStalledFixture:true,rawPrivateAssignmentAbsentFromProvider:true,noPageActionDispatched:true,manualPrivateCloseWhilePlanning:true,hostBusyFalseAfterClear:true,providerStreamClosed:true,noPlanningRetry:true,reopenedPartitionDistinct:true,privatePolicyFixture:policyFixture,privatePolicyNotInheritedOnReopen:policyFixture,normalPolicyUnchanged:policyFixture,noTerminalContinuationInvented:true,knownPrivateValueAbsentFromUserDataAndLogs:true,onlyExternalSeedNormalJournal:true,normalCheckpointRowsUnchanged:true,normalCatalogPreservedPrivateCatalogHidden:true,externalNormalSeedFixture:true,noPersistentL2TaskRows:true,actualManualMainShutdown:true,actualSidecarStopped:true,terminalAgentWindowClose:false,modelInference:false,packagedApp:false,acceptance:'not-attested',platform:process.platform,arch:process.arch};
 report.sha256=Object.fromEntries([__filename,'src/main.ts','src/security/agent_data_policy.ts','dist/electron-main.js','dist/security/agent_data_policy.js',env.OYVYO_AGENT_BIN].map(file=>[file,crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')]));
 if(process.env.OYVYO_PRIVATE_NORMAL_ISOLATION_REPORT)fs.writeFileSync(process.env.OYVYO_PRIVATE_NORMAL_ISOLATION_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}catch(error){console.error('Real main active chat drain failed:',error);console.error('Synthetic request diagnostics:',JSON.stringify(requestDiagnostics));process.exitCode=1;fs.writeFileSync('/tmp/oyvyo-private-normal-isolation-failure.log',logs.join(''));}
finally{await connection?.close().catch(()=>{});if(child&&child.exitCode===null){child.kill('SIGTERM');await Promise.race([new Promise(resolve=>child.once('exit',resolve)),delay(5000)]);if(child.exitCode===null)child.kill('SIGKILL');}if(sidecarPid){const row=processRows().find(row=>row.pid===sidecarPid);if(row?.command.includes('oyvyo-agent'))try{process.kill(sidecarPid,'SIGTERM');}catch{}}for(const response of heldResponses)response.destroy();providerServer?.closeAllConnections();await new Promise(resolve=>providerServer?.close(resolve)??resolve());fs.rmSync(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
