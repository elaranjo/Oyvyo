/* Real source runtime/CDP/Rust/SQLite. A second SQLite process injects CAS
 * conflicts at selected boundaries. Planner/assessors/owner guard are fixtures;
 * not actual main registry, model quality, installed app or crash recovery. */
require('ts-node/register/transpile-only');
const {app,BrowserWindow}=require('electron');
const {BrowserManager}=require('../core/browser_manager');
const {runBrowserTask}=require('../core/browser_task_runtime');
const {RustSidecarClient}=require('../core/rust_sidecar_client');
const {AgentPrivateInputs}=require('../security/agent_private_input');
const {VisualPerceptionLayer}=require('../ai/visual_perception');
const {HumanInteraction}=require('../ai/human_interaction');
const {ActionAgent}=require('../agents/action_agent');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
app.on('window-all-closed',()=>{});
const root=fs.mkdtempSync(path.join(os.tmpdir(),'oyvyo-auto-capture-fault-'));app.setPath('userData',root);
let win,manager,client,plannerCalls=0,currentCase,point,lastMutation,taskId,injected=false,operationReported=false;
const results=[],wire=[];
const page=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Checkpoint fixture</title><button id="open">Open panel</button><output id="receipt">Awaiting action</output><script>window.actionCount=0;document.getElementById("open").onclick=()=>{window.actionCount++;document.getElementById("receipt").textContent="PUBLIC_ACTION_DELIVERED"}</script>');});
const planner=http.createServer((req,res)=>{let body='';req.on('data',c=>body+=c);req.on('end',()=>{try{
 assert.equal(req.url,'/api/chat');const input=JSON.parse(body),prompt=input.messages.at(-1).content;
 const controls=JSON.parse(prompt.split('\nCURRENT CONTROLS (prioritized by overlap with the task):\n')[1]?.split('\nRECENT ACTION HISTORY:\n')[0]??'""');const target=controls.match(/\[(\d+)\] button "Open panel"/);assert.ok(target);
 plannerCalls++;assert.ok(plannerCalls<=2,'No automatic retry of the browser action');
 res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{content:JSON.stringify({action_type:'click',target_id:Number(target[1]),x:null,y:null,value:null,thought:'The requested public action receipt becomes visible',effect_dependency:'independent'})}}));
}catch(error){res.statusCode=500;res.end(JSON.stringify({error:error.message}));}});});
const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));
const database=()=>path.join(root,'profiles',currentCase,'agent-operational.sqlite3');
const query=script=>JSON.parse(execFileSync('python3',['-c',script,database(),taskId],{encoding:'utf8'}));
const read=()=>query("import sqlite3,json,sys\nfrom urllib.parse import quote\nc=sqlite3.connect('file:'+quote(sys.argv[1])+'?mode=ro',uri=True)\nr=c.execute('select payload,revision from checkpoints where task_id=?',(sys.argv[2],)).fetchone()\nprint(json.dumps({'payload':json.loads(r[0]),'revision':r[1]}))");
(async()=>{try{
 await app.whenReady();await listen(page);await listen(planner);const url=`http://127.0.0.1:${page.address().port}/`;
 client=new RustSidecarClient({executablePath:path.resolve(process.env.OYVYO_SIDECAR_PATH),env:{...process.env,OYVYO_USER_DATA_DIR:root,OYVYO_MODELS_DIR:path.join(root,'absent-models')}});assert.equal((await client.start()).state,'ready');
 const request=client.request.bind(client);client.request=async(type,payload,...args)=>{
  wire.push({case:currentCase,type});if(type==='agent_start')taskId=payload.task_id;if(type==='agent_action_result')operationReported=true;
  if(type.startsWith('agent_')&&!['agent_checkpoint','agent_get_state','agent_cancel'].includes(type))lastMutation=type;
  if(type==='agent_checkpoint'&&payload.checkpoint.phase==='commit'&&!injected&&(
    point==='admission'||point==='dispatch'&&payload.dispatch_action_id||point==='operation'&&lastMutation==='agent_action_result'||point==='effect'&&lastMutation==='agent_effect_assessment'||(point==='initial-goal'&&!operationReported||point==='goal'&&operationReported)&&lastMutation==='agent_completion_assessment')){
   injected=true;
   if(point!=='admission'){
    const update=query("import sqlite3,json,sys\nc=sqlite3.connect(sys.argv[1])\nc.execute('update checkpoints set revision=revision+1 where task_id=?',(sys.argv[2],))\nc.commit()\nprint(json.dumps({'changed':c.total_changes}))");assert.equal(update.changed,1);
   }
  }
  return request(type,payload,...args);
 };
 manager=new BrowserManager({maxConnectAttempts:1});
 for(point of ['admission','initial-goal','dispatch','operation','effect','goal']){
  currentCase=`fault-${point}`;plannerCalls=0;lastMutation=undefined;taskId=undefined;injected=false;operationReported=false;
  if(win&&!win.isDestroyed())win.destroy();win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});await win.loadURL(url);
  if(point!=='admission')fs.mkdirSync(path.dirname(database()),{recursive:true,mode:0o700});
  assert.ok(await manager.attachToWebContents(win.webContents,`tab-${currentCase}`));manager.getCurrentProfileId=()=>currentCase;
  const scope={profileId:currentCase,tabId:`tab-${currentCase}`},inputs=new AgentPrivateInputs({...scope,url});inputs.watchDestruction(win.webContents,()=>inputs.revoke());
  const perception=new VisualPerceptionLayer(manager),human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:expression=>manager.evaluateAgent(expression)}),agent=new ActionAgent({aiControl:{getMode:()=> 'AI'},browserManager:manager,humanInteraction:human,visualPerception:perception});
  const reasoning={listModels:async()=>[],generate:async()=>({response:''}),chat:async request=>{
   const prompt=request.messages[0].content;
   if(prompt.includes('TASK COMPLETION ASSESSMENT')){const after=JSON.parse(prompt.match(/CURRENT PAGE \(reference page_after\): (.*)/)?.[1]??'{}'),complete=after.text?.includes('PUBLIC_ACTION_DELIVERED')===true;
    return{response:JSON.stringify({answer:(complete)?{schema_version:1,text:('Synthetic reviewer checks the actual public receipt')}:null,status:complete?'complete':'pending',completed:complete,quote:complete?'PUBLIC_ACTION_DELIVERED':null,confidence:0.99,evidence:['page_after'],explanation:'Synthetic reviewer checks the actual public receipt',next_requirement:complete?null:{kind:'action',missing_delivery:'Public receipt is absent',next_step:'Open the requested panel'}})};}
   return{response:JSON.stringify({effect:'confirmed',impact:'nonblocking',evidence:['before_page','after_page'],uncertainty:null})};
  }};
  const events=[];const result=await runBrowserTask({browserScope:scope,taskStorage:{kind:'normal',profile_id:currentCase},operationalCheckpoints:{isCurrent:owner=>owner.profileId===currentCase&&owner.tabId===scope.tabId&&!win.webContents.isDestroyed()},privateInputs:inputs,
   instruction:'Open panel and verify its public action receipt',reasoning,sidecar:client,planner:{provider:'ollama',endpoint:`http://127.0.0.1:${planner.address().port}`},actionPlannerModel:'fixture',permissionRules:[{decision:'allow',reason:'Synthetic fixture'}],maxSteps:2,
   deps:{actionAgent:agent,browserManager:manager,navigationTimeoutMs:0,decisionGate:{evaluate:async({gate})=>({applied:true,effectiveBranch:gate==='intent-route'?'DirectLocalAction':gate==='pre-execution'?'ready':'structured_sufficient'})},requestApproval:async()=>({approved:true}),log:event=>events.push(event),progress:event=>events.push(event)}});
  assert.equal(injected,true,`${point}: expected persistence boundary reached; reply=${result.reply}`);assert.equal(result.success,false,`${point}: no success after failed durable capture`);assert.equal(result.suspended,true);
  assert.equal((await client.getTaskState(taskId)).status,'Suspended');
  const count=await manager.evaluate('window.actionCount');assert.equal(count,['admission','initial-goal','dispatch'].includes(point)?0:1,`${point}: no browser replay`);
  assert.ok(!events.some(e=>e.type==='complete'&&e.success===true));
  if(point==='admission')assert.equal(fs.existsSync(database()),false);else assert.equal(read().payload.state.disposition,'suspended');
  if(point==='operation')assert.ok(result.reply.includes('incerto'),'Dispatched action with unconfirmed capture remains uncertain');
  results.push({point,operationReportedBeforeFailure:operationReported,actualSqliteCasConflict:point!=='admission',actualMissingProfileWriteFailure:point==='admission',browserActions:count,noReplay:true,noFalseSuccess:true,recoverableSuspendedTask:true,durableSuspendedRecord:point!=='admission',busyOwnerFixture:true});inputs.clear();await manager.disconnect();
 }
 const report={passed:true,actualSourceRuntimeCdpRustSqlite:true,independentPythonWriterAndReadback:true,automaticOperationalCapture:true,plannerAndAssessorsFixture:true,physicalOwnerFixture:true,actualMainChatRegistry:false,modelInference:false,productRestore:false,results,candidateSha256:crypto.createHash('sha256').update(fs.readFileSync(process.env.OYVYO_SIDECAR_PATH)).digest('hex'),acceptance:'not-attested'};
 if(process.env.OYVYO_AUTO_CAPTURE_FAILURE_REPORT)fs.writeFileSync(process.env.OYVYO_AUTO_CAPTURE_FAILURE_REPORT,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
}finally{if(manager)await manager.disconnect();if(client)await client.stop(1500);if(win&&!win.isDestroyed())win.destroy();await Promise.all([new Promise(r=>page.close(r)),new Promise(r=>planner.close(r))]);fs.rmSync(root,{recursive:true,force:true});}})().then(()=>app.exit(0)).catch(error=>{console.error('Automatic capture failure smoke failed:',error);console.error(JSON.stringify({point,plannerCalls,injected,lastMutation,wire:wire.slice(-20)}));app.exit(1);});
