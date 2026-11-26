/* Isolated gate/routing test candidate; real Electron/CDP/SDK/Rust with local
 * HTML, loopback planner and independent assessors from synthetic fixtures. */
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const out=__dirname,meta=JSON.parse(fs.readFileSync(path.join(out,'candidate.json'))),root=meta.temporaryRoot,sdk=path.join(root,'sdk');
const {BrowserManager}=require(path.join(sdk,'core/browser_manager'));
const {runBrowserTask}=require(path.join(sdk,'core/browser_task_runtime'));
const {RustSidecarClient}=require(path.join(sdk,'core/rust_sidecar_client'));
const {AgentPrivateInputs}=require(path.join(sdk,'security/agent_private_input'));
const {VisualPerceptionLayer}=require(path.join(sdk,'ai/visual_perception'));
const {HumanInteraction}=require(path.join(sdk,'ai/human_interaction'));
const {ActionAgent}=require(path.join(sdk,'agents/action_agent'));
const userData=fs.mkdtempSync(path.join(os.tmpdir(),'aether-typed-browser-user-'));
app.setPath('userData',userData);app.on('window-all-closed',()=>{});
const page=http.createServer((_req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Public test</title><label><input id="open" type="checkbox" aria-label="Enable alerts">Enable alerts</label><output id="receipt">Awaiting action</output><script>window.actionCount=0;document.getElementById("open").onchange=()=>{window.actionCount++;document.getElementById("receipt").textContent="PUBLIC_ACTION_DELIVERED"}</script>');});
let plannerCalls=0,plannerError,typedAssessmentCount=0;
const planner=http.createServer((req,res)=>{let raw='';req.on('data',c=>raw+=c);req.on('end',()=>{try{
 const input=JSON.parse(raw),prompt=input.messages.at(-1).content;
 const controls=JSON.parse(prompt.split('\nCURRENT CONTROLS (prioritized by overlap with the task):\n')[1]?.split('\nRECENT ACTION HISTORY:\n')[0]??'""');
 const target=controls.match(/\[(\d+)\][^\n]*Enable alerts/i);assert.ok(target,'fixture target missing in current controls');
 plannerCalls++;assert.ok(plannerCalls<=2,'unexpected repeated planner call');
 const action={action_type:'click',target_id:Number(target[1]),x:null,y:null,value:null,thought:'The public receipt appears',effect_dependency:'independent'};
 const expectation={schema_version:1,subject:{kind:'control',target_id:Number(target[1])},predicate:{kind:'control_property_equals',property:'checked',value:{kind:'boolean',value:true}}};
 res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{content:JSON.stringify({action,expectation})}}));
}catch(error){plannerError=String(error);res.statusCode=500;res.end(JSON.stringify({error:'fixture planner failure'}));}});});
const listen=s=>new Promise((resolve,reject)=>{s.once('error',reject);s.listen(0,'127.0.0.1',resolve)});
const close=s=>new Promise(resolve=>s.close(()=>resolve()));
(async()=>{
 let win,manager,client,inputs,owned;
 const wire=[],decisions=[],events=[];const report={scope:'isolated typed gate/routing candidate, real Electron/CDP/runtime/SDK/JSONL/Rust, fixture planner and assessors',acceptance:'not-attested',modelInference:false,userData:'temporary'};
 try{
  await app.whenReady();await listen(page);await listen(planner);
  const url='http://127.0.0.1:'+page.address().port+'/';
  const binary=path.join(root,'target/debug/oyvyo-agent');
  client=new RustSidecarClient({executablePath:binary,env:{...process.env,OYVYO_USER_DATA_DIR:userData,OYVYO_MODELS_DIR:path.join(userData,'no-models')},
    spawnProcess:(exe,args,options)=>{owned=require('child_process').spawn(exe,args,options);return owned;}});
  const status=await client.start();assert(status.capabilities.includes('agent.typed-effect-expectation.v1'));
  const request=client.request.bind(client);client.request=async(type,payload,...args)=>{wire.push({type,typed:payload?.expectation_contract});return request(type,payload,...args)};
  const next=client.nextTaskAction.bind(client);client.nextTaskAction=async(...args)=>{const result=await next(...args);decisions.push(result);return result};
  win=new BrowserWindow({show:false,webPreferences:{sandbox:true,nodeIntegration:false,contextIsolation:true,backgroundThrottling:false}});await win.loadURL(url);
  const {windowContextRegistry}=require(path.join(sdk,'profiles/window_context_registry'));
  windowContextRegistry.bindWindow(win,{id:'fixture-profile',name:'Fixture',partition:'fixture',status:'active',isDefault:false});
  manager=new BrowserManager({maxConnectAttempts:1});assert(await manager.attachToWebContents(win.webContents,'fixture-tab'));
  assert.equal(manager.isAgentScopeCurrent({profileId:'fixture-profile',tabId:'fixture-tab'}),true);
  const scope={profileId:'fixture-profile',tabId:'fixture-tab',windowId:'fixture-window'};
  inputs=new AgentPrivateInputs({...scope,url});inputs.watchDestruction(win.webContents,()=>inputs.revoke());
  const perception=new VisualPerceptionLayer(manager),human=new HumanInteraction({getClient:()=>manager.getClient(),evaluateAgent:expression=>manager.evaluateAgent(expression)}),agent=new ActionAgent({aiControl:{getMode:()=> 'AI'},browserManager:manager,humanInteraction:human,visualPerception:perception});
  const reasoning={listModels:async()=>[],generate:async()=>({response:''}),chat:async request=>{
   const prompt=request.messages[0].content;
   if(prompt.includes('TASK COMPLETION ASSESSMENT')){const after=JSON.parse(prompt.match(/CURRENT PAGE \(reference page_after\): (.*)/)?.[1]??'{}'),complete=after.text?.includes('PUBLIC_ACTION_DELIVERED')===true;
    return{response:JSON.stringify({status:complete?'complete':'pending',completed:complete,quote:complete?'PUBLIC_ACTION_DELIVERED':null,confidence:0.99,evidence:['page_after'],explanation:'Synthetic reviewer checks the public receipt',answer:complete?{schema_version:1,text:'PUBLIC_ACTION_DELIVERED'}:null,next_requirement:complete?null:{kind:'action',missing_delivery:'Public receipt is absent',next_step:'Open the requested panel'}})};}
   const marker='Typed expected predicate (proposal to verify, not evidence or authorization): '; const line=prompt.split(marker)[1]?.split('\n')[0]; assert.ok(line); const typed=JSON.parse(line); assert.equal(typed.subject.kind,'control'); assert.deepEqual(typed.predicate,{kind:'control_property_equals',property:'checked',value:{kind:'boolean',value:true}}); const state=JSON.parse(prompt.split('Scoped observed control state (native acquisition, not authorization): ')[1]?.split('. A null state')[0]??'null'); assert.deepEqual(state,{property:'checked',before:false,after:true,sameControlObserved:true,evidenceOnly:true}); assert.ok(!prompt.includes('agent-element-v1:')); typedAssessmentCount++;
   return{response:JSON.stringify({effect:'confirmed',impact:'nonblocking',evidence:['before_page','after_page'],uncertainty:null})};
  }};
  const result=await runBrowserTask({browserScope:scope,privateInputs:inputs,instruction:'Enable alerts and verify its public action receipt',reasoning,sidecar:client,
   planner:{provider:'ollama',endpoint:'http://127.0.0.1:'+planner.address().port},actionPlannerModel:'fixture',permissionRules:[{decision:'allow',reason:'Synthetic fixture'}],maxSteps:2,
   deps:{actionAgent:agent,browserManager:manager,navigationTimeoutMs:0,decisionGate:{evaluate:async({gate})=>({applied:true,effectiveBranch:gate==='intent-route'?'DirectLocalAction':gate==='pre-execution'?'ready':'structured_sufficient'})},requestApproval:async()=>({approved:true}),log:e=>events.push(e),progress:e=>events.push(e)}});
  const count=await manager.evaluate('window.actionCount'),text=await manager.evaluate('document.getElementById("receipt").textContent');
  report.result=result;report.events=events;report.browserActions=count;report.publicReceipt=text;report.plannerCalls=plannerCalls;report.plannerError=plannerError;report.wire=wire;report.decisionKinds=decisions.map(d=>d.kind);
  assert.equal(count,1);assert.equal(text,'PUBLIC_ACTION_DELIVERED');assert.equal(result.success,true);
  assert.equal(decisions.filter(d=>d.kind==='action'&&d.typedExpectation).length,1);
  assert(wire.some(x=>x.type==='agent_next_action'&&x.typed==='agent.typed-effect-expectation.v1'));
  assert(wire.some(x=>x.type==='agent_effect_assessment'));assert(wire.some(x=>x.type==='agent_completion_assessment'));
  assert.ok(typedAssessmentCount>=1);report.typedAssessmentCount=typedAssessmentCount;report.passed=true;report.typedReceiptCorrelated=true;report.effectAndGoalAssessmentSent=true;
 }catch(error){report.passed=false;report.error=String(error.stack||error);report.plannerCalls=plannerCalls;report.plannerError=plannerError;report.wire=wire;report.events=events;report.decisionKinds=decisions.map(d=>d.kind);process.exitCode=1;}
 finally{
  try{inputs?.clear();await manager?.disconnect();await client?.stop(1500);if(win&&!win.isDestroyed())win.destroy();await Promise.all([close(page),close(planner)]);}catch(error){report.cleanupError=String(error);process.exitCode=1;}
  report.sidecarExit=owned?.exitCode;report.sidecarSignal=owned?.signalCode;
  try{fs.rmSync(userData,{recursive:true,force:true});report.temporaryUserDataRemoved=!fs.existsSync(userData);}catch(error){report.cleanupError=String(error);process.exitCode=1;}
  fs.writeFileSync(path.join(out,process.env.OYVYO_PROBE_RESULT||'result.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report));app.exit(process.exitCode||0);
 }
})().catch(error=>{console.error(error);app.exit(1)});
